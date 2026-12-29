import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Sparkles } from 'lucide-react';
import { useWakeLock } from './hooks/useWakeLock';
import { useGistSync } from './hooks/useGistSync';
import { useRecipeImage } from './hooks/useRecipeImage';
import { chatKeyFor, useRecipeChat } from './hooks/useRecipeChat';
import { PantryInput, type PantryInputRef } from './components/PantryInput';
import { RecipeCard } from './components/RecipeCard';
import { RecipeChat } from './components/RecipeChat';
import { SpiceRack, type SpiceRackRef } from './components/SpiceRack';
import { KitchenAppliances, type KitchenAppliancesRef } from './components/KitchenAppliances';
import { KitchenSwitcher } from './components/KitchenSwitcher';
import { ShoppingList } from './components/ShoppingList';
import { WelcomeDialog } from './components/WelcomeDialog';
import { CopyPasteDialog } from './components/CopyPasteDialog';
import { ImageGenCostDialog } from './components/ImageGenCostDialog';
import { ReplaceRecipeDialog } from './components/ReplaceRecipeDialog';
import { generateRecipes, buildRecipePrompt, parseRecipeResponse } from './services/llm';
import type { PantryItem, MealPlan, Recipe, Ingredient, Notification } from './types';
import { useLocalStorage, writeLocalStorageExternal } from './hooks/useLocalStorage';
import { useKitchens } from './hooks/useKitchens';
import { useWeather } from './hooks/useWeather';
import { buildMiniPantry, recomputeShoppingList, mergeWithPinned } from './utils/recipeReplacement';
import { generateId } from './utils/idGenerator';
import { generateShareUrl } from './utils/sharing';
import { parseSharedUrlParams } from './utils/sharedUrlParams';
import { Header } from './components/Header';
import { SettingsPanel, type SettingsPanelRef } from './components/SettingsPanel';
import { getModalCount, useModalOpen } from './hooks/useFocusTrap';
import { useSettings } from './contexts/SettingsContext';
import { STORAGE_KEYS, URL_PARAMS } from './constants';

/**
 * State of the history entries that opening a focus view pushes. It carries
 * what the view shows, so returning to it does not depend on the URL payload
 * and the size limits that guard shared links.
 */
interface FocusViewState {
  focusView: true;
  recipe: Recipe | null;
  shoppingList: Ingredient[] | null;
}

/** The view the current history entry stands for: its own state, or the URL of a shared link. */
const readFocusView = () => {
  const state = window.history.state as FocusViewState | null;
  return state?.focusView ? { ...state, hasInvalidData: false } : parseSharedUrlParams();
};

function App() {
  const pantryInputRef = useRef<PantryInputRef>(null);
  const settingsPanelRef = useRef<SettingsPanelRef>(null);
  const spiceRackRef = useRef<SpiceRackRef>(null);
  const kitchenAppliancesRef = useRef<KitchenAppliancesRef>(null);
  const savedScrollPositionRef = useRef<number>(0);
  const prevViewRecipeRef = useRef<Recipe | null>(null);
  const prevViewShoppingListRef = useRef<Ingredient[] | null>(null);
  const { useCopyPaste, apiKey, people, meals, diet, styleWishes, plannedRecipes, ownRecipes, language, imageGenAck, setImageGenAck, imageGenUnsupported, setImageGenUnsupported, t, storagePersistError } = useSettings();

  const [pantryItems, setPantryItems, pantryPersistError] = useLocalStorage<PantryItem[]>(STORAGE_KEYS.PANTRY_ITEMS, []);
  const [spices, setSpices, spicesPersistError] = useLocalStorage<string[]>(STORAGE_KEYS.SPICE_RACK, []);
  const [appliances, setAppliances, appliancesPersistError] = useLocalStorage<string[]>(STORAGE_KEYS.KITCHEN_APPLIANCES, []);

  // Named kitchen profiles (e.g. "Home" vs. "Holiday home") bundling the
  // spice rack and appliances; the active kitchen's lists stay in the two
  // legacy keys above.
  const kitchenProfiles = useKitchens({
    spices,
    appliances,
    setSpices,
    setAppliances,
    defaultKitchenName: t.kitchen.defaultName,
  });

  // Prefetched and cached, because the copy-paste flow builds its prompt
  // synchronously on click and cannot wait for a fetch. Undefined whenever
  // the active kitchen has no location or no forecast could be obtained.
  const forecast = useWeather(kitchenProfiles.activeKitchen?.location);

  const [headerMinimized, setHeaderMinimized, headerMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.HEADER_MINIMIZED, false);
  const [optionsMinimized, setOptionsMinimized, optionsMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.OPTIONS_MINIMIZED, false);
  const [pantryMinimized, setPantryMinimized, pantryMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.PANTRY_MINIMIZED, false);
  const [spiceRackMinimized, setSpiceRackMinimized, spiceRackMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.SPICE_RACK_MINIMIZED, false);
  const [kitchenAppliancesMinimized, setKitchenAppliancesMinimized, kitchenAppliancesMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.KITCHEN_APPLIANCES_MINIMIZED, false);
  const [shoppingListMinimized, setShoppingListMinimized, shoppingListMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.SHOPPING_LIST_MINIMIZED, false);
  const [recipeMissingIngredientsMinimized, setRecipeMissingIngredientsMinimized, recipeMissingMinPersistError] = useLocalStorage<boolean>(STORAGE_KEYS.RECIPE_MISSING_INGREDIENTS_MINIMIZED, false);
  const [mealPlan, setMealPlan, mealPlanPersistError] = useLocalStorage<MealPlan | null>(STORAGE_KEYS.MEAL_PLAN, null);
  // Pinned recipes survive the next generation: it plans around them instead
  // of replacing them. Ids of recipes no longer in the plan are pruned there.
  const [pinnedRecipeIds, setPinnedRecipeIds, pinnedPersistError] = useLocalStorage<string[]>(STORAGE_KEYS.PINNED_RECIPE_IDS, []);
  const pinnedRecipes = useMemo(
    () => mealPlan?.recipes.filter(r => pinnedRecipeIds.includes(r.id)) ?? [],
    [mealPlan, pinnedRecipeIds]
  );
  // Read at commit rather than captured at click: a direct generation runs
  // long enough for the user to pin or unpin in the meantime, and the plan
  // should keep what is pinned when it lands, not what was pinned when it began.
  const pinnedRecipesRef = useRef(pinnedRecipes);
  useEffect(() => { pinnedRecipesRef.current = pinnedRecipes; }, [pinnedRecipes]);
  const pinnedRecipeIdsRef = useRef(pinnedRecipeIds);
  useEffect(() => { pinnedRecipeIdsRef.current = pinnedRecipeIds; }, [pinnedRecipeIds]);
  const togglePin = useCallback((recipeId: string) => {
    setPinnedRecipeIds(prev => prev.includes(recipeId) ? prev.filter(id => id !== recipeId) : [...prev, recipeId]);
  }, [setPinnedRecipeIds]);

  // Read history state or URL params once at mount. Feeds the view initializers
  // below so shared-link routing happens on the first render (no double-render).
  // The invalid-data message is raised from an effect instead — see below.
  const [initialSharedData] = useState(readFocusView);

  const [loading, setLoading] = useState(false);
  const [notification, setNotification] = useState<Notification | null>(null);
  const notificationTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Holds a notification raised while a dialog was open, until the last one closes.
  const queuedNotificationRef = useRef<Notification | null>(null);
  const modalOpen = useModalOpen();
  const generateAbortRef = useRef<AbortController | null>(null);
  const userAbortedRef = useRef(false);

  // Welcome Dialog State
  const [showWelcome, setShowWelcome] = useState(() => {
    return localStorage.getItem(STORAGE_KEYS.WELCOME_DISMISSED) !== 'true';
  });

  // Copy-Paste Dialog State
  const [showCopyPasteDialog, setShowCopyPasteDialog] = useState(false);
  const [copyPastePrompt, setCopyPastePrompt] = useState('');

  // Single-recipe replacement state. `replaceTarget` doubles as the dialog's
  // open flag; the abort refs mirror the full-generation cancel mechanism.
  const replaceAbortRef = useRef<AbortController | null>(null);
  const replaceUserAbortedRef = useRef(false);
  const [replaceTarget, setReplaceTarget] = useState<Recipe | null>(null);
  const [replaceLoading, setReplaceLoading] = useState(false);
  const [replaceError, setReplaceError] = useState<string | null>(null);

  // Single Recipe View State (initialized from shared-link URL if present)
  const [viewRecipe, setViewRecipe] = useState<Recipe | null>(initialSharedData.recipe);
  // Single Shopping List View State (initialized from shared-link URL if present)
  const [viewShoppingList, setViewShoppingList] = useState<Ingredient[] | null>(initialSharedData.shoppingList);

  // Wake Lock for keeping screen on during cooking. Acquired automatically when
  // a single recipe is opened and released when it is closed (see effect below),
  // so the lock's lifetime matches the focus view — the only place with a toggle.
  // Note: Safari/iOS may reject the request when it isn't tied to a user gesture;
  // the hook fails gracefully and the in-card button remains for manual tapping.
  const wakeLock = useWakeLock();

  // Multi-device sync via GitHub Gist (opt-in).
  const sync = useGistSync();

  // Memoized callbacks to prevent unnecessary re-renders
  const handleCloseWelcome = useCallback(() => setShowWelcome(false), []);
  const handleShowHelp = useCallback(() => setShowWelcome(true), []);
  const handleTogglePantryMinimize = useCallback(() => setPantryMinimized(prev => !prev), [setPantryMinimized]);
  const handleToggleSpiceRackMinimize = useCallback(() => setSpiceRackMinimized(prev => !prev), [setSpiceRackMinimized]);
  const handleToggleKitchenAppliancesMinimize = useCallback(() => setKitchenAppliancesMinimized(prev => !prev), [setKitchenAppliancesMinimized]);
  const handleToggleShoppingListMinimize = useCallback(() => setShoppingListMinimized(prev => !prev), [setShoppingListMinimized]);
  const handleToggleRecipeMissingIngredientsMinimize = useCallback(() => setRecipeMissingIngredientsMinimized(prev => !prev), [setRecipeMissingIngredientsMinimized]);

  /**
   * Put a notification in the single-valued slot right now, replacing whatever
   * is there, and arm the auto-dismiss timer when the notification carries one.
   * Callers go through `showNotification`, which decides whether now is the
   * right moment; this is the half that does the showing.
   */
  const presentNotification = useCallback((notif: Notification) => {
    // Clear any existing timeout
    if (notificationTimeoutRef.current) {
      clearTimeout(notificationTimeoutRef.current);
      notificationTimeoutRef.current = null;
    }
    setNotification(notif);
    // Auto-dismiss if timeout is set
    if (notif.timeout) {
      notificationTimeoutRef.current = setTimeout(() => {
        setNotification(null);
        notificationTimeoutRef.current = null;
      }, notif.timeout);
    }
  }, []);

  /**
   * Raise a notification, holding it back while any dialog is open.
   *
   * A toast renders in the document flow, so while a dialog is up it sits behind
   * that dialog's z-[60] backdrop and, because every dialog is aria-modal,
   * outside the accessibility tree: neither seen nor heard. A held notification
   * is released by the effect below once the last dialog closes, which gives it
   * its full timeout and a freshly mounted role="alert".
   *
   * Identity is stable — the modal count is read imperatively rather than
   * subscribed to — because several `useCallback`s downstream depend on it.
   */
  const showNotification = useCallback((notif: Notification) => {
    // Only notifications without an action. An undo toast is raised by a click
    // on the page, which a modal covers, so it cannot land here in the first
    // place — and deferring one would be wrong anyway: deleteRecipe runs a
    // second timer that commits the deletion, so a held toast would offer Undo
    // after the deed had already committed.
    //
    // A path that reloads the page while a dialog is open (GistSyncDialog's
    // disable, Header's import) drops whatever is held. That is accepted: the
    // message describes state from before the reload.
    if (!notif.action && getModalCount() > 0) {
      queuedNotificationRef.current = notif; // last one wins, like the visible slot
      return;
    }
    presentNotification(notif);
  }, [presentNotification]);

  const clearNotification = useCallback(() => {
    if (notificationTimeoutRef.current) {
      clearTimeout(notificationTimeoutRef.current);
      notificationTimeoutRef.current = null;
    }
    queuedNotificationRef.current = null;
    setNotification(null);
  }, []);

  // Release a held notification once the last dialog closes. getModalCount() is
  // re-read here because StrictMode's double mount takes the count 1 -> 0 -> 1
  // in dev, and the store snapshot can surface that transient zero.
  //
  // A live undo toast also holds the release back. The slot is single-valued,
  // so releasing over one would drop the Undo button while the timer behind it
  // keeps running — deleteRecipe commits five seconds after the click whether
  // or not its toast is still on screen. Every undo toast carries a timeout, so
  // clearing `notification` re-runs this effect and the held message follows.
  useEffect(() => {
    if (modalOpen || getModalCount() > 0 || notification?.action) return;
    const queued = queuedNotificationRef.current;
    if (!queued) return;
    queuedNotificationRef.current = null;
    presentNotification(queued);
  }, [modalOpen, notification, presentNotification]);

  // On-demand recipe image generation, persisted in IndexedDB.
  // The four capabilities below follow the stored key alone. `useCopyPaste`
  // decides one thing only — whether the meal plan is generated directly or
  // prepared as a prompt — so a user who prefers the copy-paste route can still
  // use the key for everything else. Standalone shared-link views (no meal plan
  // loaded) still can't generate images, since there's nowhere to persist.
  const recipeIds = useMemo(() => mealPlan?.recipes.map(r => r.id) ?? [], [mealPlan]);
  const handleFreeTierLimit = useCallback(() => {
    setImageGenUnsupported(true);
    showNotification({ message: t.errors.imageFreeTierUnsupported, type: 'error', timeout: 5000 });
  }, [setImageGenUnsupported, showNotification, t.errors.imageFreeTierUnsupported]);
  const recipeImage = useRecipeImage(recipeIds, { onFreeTierLimit: handleFreeTierLimit });
  // Hidden only where an attempt is pointless: no key, or a key already found
  // to have no image quota. The cost itself is a question for the first click,
  // not for a setting somewhere else.
  const canGenerateImages = !!apiKey && !imageGenUnsupported;
  const canReplaceRecipes = !!apiKey;

  // In-kitchen chat about the recipe being cooked. Unlike image generation it
  // needs no persistence target, so it also works on a recipe opened from a
  // shared link (using the viewer's own key). Transcripts are held here, at the
  // app root, so they survive leaving and re-entering the focus view.
  const recipeChat = useRecipeChat();
  const canChat = !!apiKey;

  // First click on a Generate-image button asks about the cost, then generates
  // the recipe it was clicked for; later clicks go straight through.
  const [imageCostRecipe, setImageCostRecipe] = useState<Recipe | null>(null);
  const requestRecipeImage = useCallback((recipe: Recipe) => {
    if (!imageGenAck) {
      setImageCostRecipe(recipe);
      return;
    }
    void recipeImage.generate(recipe);
  }, [imageGenAck, recipeImage]);
  const handleImageCostAccept = useCallback(() => {
    const recipe = imageCostRecipe;
    setImageGenAck(true);
    setImageCostRecipe(null);
    if (recipe) void recipeImage.generate(recipe);
  }, [imageCostRecipe, setImageGenAck, recipeImage]);

  // A corrupted shared link is reported through showNotification rather than
  // from the notification initializer: WelcomeDialog is open on a first visit,
  // and a message set during mount would sit behind its backdrop just like the
  // background ones. Ref-guarded so a language switch doesn't re-raise it.
  const invalidSharedDataShownRef = useRef(false);
  useEffect(() => {
    if (!initialSharedData.hasInvalidData || invalidSharedDataShownRef.current) return;
    invalidSharedDataShownRef.current = true;
    showNotification({ message: t.invalidSharedData, type: 'error' });
  }, [initialSharedData.hasInvalidData, showNotification, t.invalidSharedData]);

  // Storage error notification — deduplicated via ref guard
  const storageErrorShownRef = useRef(false);
  const [shoppingListCheckedPersistError, setShoppingListCheckedPersistError] = useState(false);
  const anyPersistError = storagePersistError || pantryPersistError || spicesPersistError ||
    appliancesPersistError || headerMinPersistError || optionsMinPersistError || pantryMinPersistError ||
    spiceRackMinPersistError || kitchenAppliancesMinPersistError || shoppingListMinPersistError ||
    recipeMissingMinPersistError || mealPlanPersistError || shoppingListCheckedPersistError ||
    pinnedPersistError || kitchenProfiles.persistError;

  useEffect(() => {
    if (anyPersistError && !storageErrorShownRef.current) {
      showNotification({ message: t.storageError, type: 'error' });
      storageErrorShownRef.current = true;
    }
    if (!anyPersistError) {
      storageErrorShownRef.current = false;
    }
  }, [anyPersistError, showNotification, t.storageError]);

  // Notify on successful pull from remote (one-shot per pull, ref-guarded like
  // the sync-error and storage-error effects)
  const pullNotificationShownRef = useRef(false);
  useEffect(() => {
    if (!sync.justPulledFromRemote) {
      pullNotificationShownRef.current = false;
      return;
    }
    if (pullNotificationShownRef.current) return;
    pullNotificationShownRef.current = true;

    showNotification({ message: t.sync.pulledNotification, type: 'undo', timeout: 3000 });
    sync.acknowledgePull();
  }, [sync, showNotification, t.sync.pulledNotification]);

  // Surface sync errors to the user (category-specific message, one-shot per error state change)
  const syncErrorShownRef = useRef<string | null>(null);
  // The error toast has no timeout, so a later successful sync has to take it
  // down again, or it outlives the failure it reports. Matched by identity, so
  // a message that has since replaced it in the slot is left alone.
  const syncErrorNotificationRef = useRef<Notification | null>(null);
  useEffect(() => {
    if (sync.status !== 'error' || sync.errorKind === null) {
      syncErrorShownRef.current = null;
      const shown = syncErrorNotificationRef.current;
      if (sync.status === 'synced' && shown) {
        syncErrorNotificationRef.current = null;
        if (queuedNotificationRef.current === shown) queuedNotificationRef.current = null;
        setNotification(prev => (prev === shown ? null : prev));
      }
      return;
    }
    if (syncErrorShownRef.current === sync.errorKind) return;
    syncErrorShownRef.current = sync.errorKind;

    const message = {
      unauthorized: t.sync.errorUnauthorized,
      notFound: t.sync.errorNotFound,
      payload: t.sync.errorPayload,
      network: t.sync.errorNetwork,
    }[sync.errorKind];
    const notif: Notification = { message, type: 'error' };
    syncErrorNotificationRef.current = notif;
    showNotification(notif);
  }, [sync.status, sync.errorKind, showNotification, t.sync.errorUnauthorized, t.sync.errorNotFound, t.sync.errorPayload, t.sync.errorNetwork]);

  // Cleanup notification timeout on unmount. The held notification is
  // deliberately *not* cleared here: a ref is collected with the component, so
  // there is nothing to leak, and StrictMode's simulated unmount in dev would
  // otherwise discard a notification held for a dialog that is still open.
  useEffect(() => {
    return () => {
      if (notificationTimeoutRef.current) {
        clearTimeout(notificationTimeoutRef.current);
      }
    };
  }, []);

  // Scroll management for standalone view transitions (recipe or shopping list)
  useEffect(() => {
    const isSingleView = viewRecipe !== null || viewShoppingList !== null;
    const wasSingleView = prevViewRecipeRef.current !== null || prevViewShoppingListRef.current !== null;

    if (isSingleView) {
      // Entering a standalone view - scroll to top
      window.scrollTo(0, 0);
    } else if (wasSingleView) {
      // Returning to overview - restore the position it was last left at
      window.scrollTo(0, savedScrollPositionRef.current);
    }
    prevViewRecipeRef.current = viewRecipe;
    prevViewShoppingListRef.current = viewShoppingList;
  }, [viewRecipe, viewShoppingList]);

  // Keep the wake lock's lifetime tied to the single-recipe focus view: on when
  // a recipe is open, released when it's closed. The focus view is the only
  // place exposing a toggle, so leaving the lock on after close would strand it
  // with no way to turn it off. openRecipeView already requests on the click
  // gesture (for Safari); requesting here too is a harmless no-op that also
  // covers the shared-link case, where a recipe is open on first load with no
  // preceding gesture.
  const isViewingRecipe = !!viewRecipe;
  useEffect(() => {
    if (!wakeLock.isSupported) return;
    if (isViewingRecipe) {
      wakeLock.request();
    } else {
      wakeLock.release();
    }
    // request/release are stable useCallbacks; depending only on the boolean
    // keeps the effect from re-running (and re-acquiring) on unrelated renders —
    // e.g. when the user manually toggles the lock off inside the card.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isViewingRecipe, wakeLock.isSupported]);

  useEffect(() => {
    const updateMetaTags = (title: string, description: string, url: string) => {
      // Update title
      document.title = title;

      // Update Open Graph tags
      const ogTitle = document.getElementById('og-title');
      const ogDescription = document.getElementById('og-description');
      const ogUrl = document.getElementById('og-url');

      if (ogTitle) ogTitle.setAttribute('content', title);
      if (ogDescription) ogDescription.setAttribute('content', description);
      if (ogUrl) ogUrl.setAttribute('content', url);

      // Update Twitter tags
      const twitterTitle = document.getElementById('twitter-title');
      const twitterDescription = document.getElementById('twitter-description');

      if (twitterTitle) twitterTitle.setAttribute('content', title);
      if (twitterDescription) twitterDescription.setAttribute('content', description);
    };

    if (viewRecipe) {
      const title = `${viewRecipe.title} | AI Recipe Planner`;
      const description = viewRecipe.ingredients.slice(0, 3).map(i => i.item).join(', ') +
        (viewRecipe.ingredients.length > 3 ? '...' : '');
      const url = window.location.href;
      updateMetaTags(title, description, url);
    } else if (viewShoppingList) {
      const title = `${t.shoppingList} | AI Recipe Planner`;
      const description = 'Your shopping list from AI Recipe Planner';
      const url = window.location.href;
      updateMetaTags(title, description, url);
    } else {
      const title = 'AI Recipe Planner';
      const description = 'Turn your pantry into delicious meal plans with AI';
      const url = window.location.origin + window.location.pathname;
      updateMetaTags(title, description, url);
    }
  }, [viewRecipe, viewShoppingList, t.shoppingList]);

  const openRecipeView = useCallback((recipe: Recipe) => {
    savedScrollPositionRef.current = window.scrollY;
    setViewRecipe(recipe);
    // Acquire the wake lock here, synchronously within the click handler, so the
    // request is tied to the user gesture. Safari/iOS rejects a request made
    // from the effect below because by then the gesture's activation is gone.
    wakeLock.request();
    // Update URL without reload
    const shareUrl = generateShareUrl(URL_PARAMS.RECIPE, recipe);
    const state: FocusViewState = { focusView: true, recipe, shoppingList: null };
    window.history.pushState(state, '', shareUrl);
    // wakeLock.request is a stable useCallback; depending on the wakeLock object
    // itself would needlessly rebuild this handler every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wakeLock.request]);

  const openShoppingListView = useCallback((items: Ingredient[]) => {
    savedScrollPositionRef.current = window.scrollY;
    setViewShoppingList(items);
    // Update URL without reload
    const shareUrl = generateShareUrl(URL_PARAMS.SHOPPING_LIST, items);
    const state: FocusViewState = { focusView: true, recipe: null, shoppingList: items };
    window.history.pushState(state, '', shareUrl);
  }, []);

  // The X takes the same way out as the back gesture: it steps back over the
  // entry that opening the view pushed, so the next Back does not reopen what
  // was just closed. A shared link has no such entry — stepping back from it
  // would leave the app — so there the overview is pushed instead.
  const closeFocusView = useCallback(() => {
    setViewRecipe(null);
    setViewShoppingList(null);
    if (window.history.state?.focusView) {
      window.history.back();
    } else {
      window.history.pushState({}, '', window.location.pathname);
    }
  }, []);

  // Back and forward change the URL without a reload; the view follows it.
  useEffect(() => {
    const handlePopState = () => {
      const { recipe, shoppingList } = readFocusView();
      if (!prevViewRecipeRef.current && !prevViewShoppingListRef.current) {
        // Already on the overview, after the X or the step back below.
        if (!recipe && !shoppingList) return;
        // An open dialog holds the overview, or its running request would lose
        // its Cancel button. Return to the overview's entry: views opened in the
        // app lie ahead of it, a shared link lies behind.
        if (getModalCount() > 0) {
          if (window.history.state?.focusView) window.history.back();
          else window.history.forward();
          return;
        }
        // Forward does not pass through openRecipeView.
        savedScrollPositionRef.current = window.scrollY;
      }
      setViewRecipe(recipe);
      setViewShoppingList(shoppingList);
      // The cost question does not name its recipe, so it must not outlive the
      // view it was asked in.
      setImageCostRecipe(null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const addPantryItem = useCallback((v: PantryItem) => {
    // Newest first: the entry shows up right below the input it was typed into.
    setPantryItems(prev => [v, ...prev]);
  }, [setPantryItems]);

  const removePantryItem = useCallback((id: string) => {
    setPantryItems(prev => prev.filter(v => v.id !== id));
  }, [setPantryItems]);

  const updatePantryItem = useCallback((id: string, newAmount: string) => {
    setPantryItems(prev => prev.map(item =>
      item.id === id ? { ...item, amount: newAmount } : item
    ));
  }, [setPantryItems]);

  const clearShoppingList = useCallback(() => {
    if (!mealPlan) return;
    const backupList = mealPlan.shoppingList;
    const backupCheckedRaw = localStorage.getItem(STORAGE_KEYS.SHOPPING_LIST_CHECKED);
    setMealPlan({ ...mealPlan, shoppingList: [] });
    writeLocalStorageExternal(STORAGE_KEYS.SHOPPING_LIST_CHECKED, undefined);
    showNotification({
      message: t.undo.shoppingListCleared,
      type: 'undo',
      anchor: 'shopping-list',
      action: {
        label: t.undo.action,
        ariaLabel: `${t.undo.action} ${t.undo.shoppingListCleared.toLowerCase()}`,
        onClick: () => {
          setMealPlan(prev => prev ? { ...prev, shoppingList: backupList } : prev);
          if (backupCheckedRaw !== null) {
            try {
              writeLocalStorageExternal(STORAGE_KEYS.SHOPPING_LIST_CHECKED, JSON.parse(backupCheckedRaw));
            } catch {
              // Malformed backup — skip restoring checked state.
            }
          }
          clearNotification();
        }
      },
      timeout: 5000
    });
  }, [mealPlan, setMealPlan, showNotification, clearNotification, t.undo.shoppingListCleared, t.undo.action]);

  const emptyPantry = useCallback(() => {
    const backup = [...pantryItems];
    setPantryItems([]);
    showNotification({
      message: t.undo.pantryEmptied,
      type: 'undo',
      anchor: 'pantry',
      action: {
        label: t.undo.action,
        ariaLabel: `${t.undo.action} ${t.undo.pantryEmptied.toLowerCase()}`,
        onClick: () => {
          setPantryItems(backup);
          clearNotification();
        }
      },
      timeout: 5000
    });
  }, [pantryItems, setPantryItems, showNotification, clearNotification, t.undo.pantryEmptied, t.undo.action]);

  const addSpice = useCallback((spice: string) => {
    setSpices(prev => {
      if (prev.includes(spice)) return prev;
      return [...prev, spice].sort((a, b) => a.localeCompare(b));
    });
  }, [setSpices]);

  const removeSpice = useCallback((spiceToRemove: string) => {
    setSpices(prev => prev.filter(s => s !== spiceToRemove));
  }, [setSpices]);

  const addAppliance = useCallback((appliance: string) => {
    setAppliances(prev => {
      if (prev.some(a => a.toLowerCase() === appliance.toLowerCase())) return prev;
      return [...prev, appliance].sort((a, b) => a.localeCompare(b));
    });
  }, [setAppliances]);

  const removeAppliance = useCallback((applianceToRemove: string) => {
    setAppliances(prev => prev.filter(a => a !== applianceToRemove));
  }, [setAppliances]);

  // Recipe deletion is deferred so the toast can occupy the card's grid slot
  // for 5s. If the user deletes a second recipe before the timer fires, we
  // commit the previous deletion synchronously to avoid stranding it.
  const [pendingDeleteRecipeId, setPendingDeleteRecipeId] = useState<string | null>(null);
  const pendingDeleteTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commitRecipeDeletion = useCallback((recipeId: string) => {
    setMealPlan(prev => {
      if (!prev) return prev;
      const remaining = prev.recipes.filter(r => r.id !== recipeId);
      return remaining.length === 0 ? null : { ...prev, recipes: remaining };
    });
  }, [setMealPlan]);

  const deleteRecipe = useCallback((recipeId: string) => {
    // Clear any pending delete-timer. If a different recipe was pending, flush
    // it synchronously so it doesn't get stranded.
    if (pendingDeleteTimeoutRef.current) {
      clearTimeout(pendingDeleteTimeoutRef.current);
      if (pendingDeleteRecipeId && pendingDeleteRecipeId !== recipeId) {
        commitRecipeDeletion(pendingDeleteRecipeId);
      }
    }
    setPendingDeleteRecipeId(recipeId);
    pendingDeleteTimeoutRef.current = setTimeout(() => {
      commitRecipeDeletion(recipeId);
      setPendingDeleteRecipeId(null);
      pendingDeleteTimeoutRef.current = null;
    }, 5000);
    showNotification({
      message: t.undo.recipeDeleted,
      type: 'undo',
      anchor: 'recipe',
      anchorId: recipeId,
      action: {
        label: t.undo.action,
        ariaLabel: `${t.undo.action} ${t.undo.recipeDeleted.toLowerCase()}`,
        onClick: () => {
          if (pendingDeleteTimeoutRef.current) {
            clearTimeout(pendingDeleteTimeoutRef.current);
            pendingDeleteTimeoutRef.current = null;
          }
          setPendingDeleteRecipeId(null);
          clearNotification();
        }
      },
      timeout: 5000
    });
  }, [pendingDeleteRecipeId, commitRecipeDeletion, showNotification, clearNotification, t.undo.recipeDeleted, t.undo.action]);

  /**
   * Confirms a new meal plan and, where there is something to go back to,
   * offers the undo. The two used to be one: no previous plan meant no toast
   * at all, so the very first generation after a reload succeeded silently.
   * `durationMs` appends how long the generation took, which is what makes a
   * timeout ceiling something the user can reason about instead of guess at;
   * the Copy-Paste route measures nothing and passes none.
   */
  const announceMealPlan = useCallback((previousMealPlan: MealPlan | null, revertCommit: () => void, durationMs?: number) => {
    // Appended at the call site rather than folded into the key: the seconds
    // read the same in all four languages, and the undo's accessible name
    // stays derived from the bare sentence so it is not read out with them.
    const message = durationMs === undefined
      ? t.undo.mealPlanReplaced
      : `${t.undo.mealPlanReplaced} (${Math.round(durationMs / 1000)}s)`;
    showNotification({
      message,
      type: 'undo',
      action: previousMealPlan ? {
        label: t.undo.action,
        ariaLabel: `${t.undo.action} ${t.undo.mealPlanReplaced.toLowerCase()}`,
        onClick: () => {
          setMealPlan(previousMealPlan);
          revertCommit();
          clearNotification();
        }
      } : undefined,
      timeout: 5000
    });
  }, [showNotification, clearNotification, setMealPlan, t.undo.mealPlanReplaced, t.undo.action]);

  /**
   * Commits a generated plan behind the pinned recipes. Checkmarks are only
   * cleared when nothing was pinned: the pinned recipes' shopping entries stay
   * as they were, and so do their checks, as with a single-recipe replacement.
   *
   * Returns what the undo needs to take back exactly what this commit did to
   * pins and checkmarks, and nothing else: a pin or a check changed while the
   * request ran, or after it landed, is the user's own and survives the undo.
   */
  const commitMealPlan = useCallback((plan: MealPlan): (() => void) => {
    const pinned = pinnedRecipesRef.current;
    const keptIds = pinned.map(r => r.id);
    const prunedPins = pinnedRecipeIdsRef.current.filter(id => !keptIds.includes(id));
    const clearedChecks = pinned.length === 0 ? localStorage.getItem(STORAGE_KEYS.SHOPPING_LIST_CHECKED) : null;
    setMealPlan(mergeWithPinned(plan, pinned));
    setPinnedRecipeIds(keptIds);
    if (pinned.length === 0) localStorage.removeItem(STORAGE_KEYS.SHOPPING_LIST_CHECKED);
    return () => {
      if (prunedPins.length > 0) {
        setPinnedRecipeIds(prev => [...prev, ...prunedPins.filter(id => !prev.includes(id))]);
      }
      if (clearedChecks === null) return;
      try {
        const parsed: unknown = JSON.parse(clearedChecks);
        // Through the hook's channel, so a mounted list re-reads it.
        if (Array.isArray(parsed)) writeLocalStorageExternal(STORAGE_KEYS.SHOPPING_LIST_CHECKED, parsed);
      } catch {
        // Malformed backup, or storage full: the plan and pins are back, and
        // the checkmarks stay cleared rather than failing the whole undo.
      }
    };
  }, [setMealPlan, setPinnedRecipeIds]);

  const handleGenerate = useCallback(async () => {
    // Flush any pending input from PantryInput, StyleWish, SpiceRack or KitchenAppliances before generating
    const pendingItem = pantryInputRef.current?.flushPendingInput();
    const pendingStyleWish = settingsPanelRef.current?.flushPendingInput();
    const pendingPlannedRecipe = settingsPanelRef.current?.flushPendingPlannedRecipe();
    const pendingSpice = spiceRackRef.current?.flushPendingInput();
    const pendingAppliance = kitchenAppliancesRef.current?.flushPendingInput();

    // If there was a pending item, include it in the pantry, style wishes, spicerack or appliances for generation
    const itemsToUse = pendingItem ? [pendingItem, ...pantryItems] : pantryItems;
    const styleWishesToUse = pendingStyleWish ? [...styleWishes, pendingStyleWish] : styleWishes;
    const plannedRecipesToUse = pendingPlannedRecipe ? [...plannedRecipes, pendingPlannedRecipe] : plannedRecipes;
    const spicesToUse = pendingSpice ? [...spices, pendingSpice] : spices;
    const appliancesToUse = pendingAppliance ? [...appliances, pendingAppliance] : appliances;

    // Handle copy-paste mode differently
    if (useCopyPaste) {
      const prompt = buildRecipePrompt({
        ingredients: itemsToUse,
        people,
        meals,
        diet,
        language,
        spices: spicesToUse,
        appliances: appliancesToUse,
        styleWishes: styleWishesToUse,
        plannedRecipes: plannedRecipesToUse,
        ownRecipes,
        keptRecipes: pinnedRecipes,
        weather: forecast,
      });
      setCopyPastePrompt(prompt);
      setShowCopyPasteDialog(true);
      return;
    }

    // API mode - require API key
    if (!apiKey) {
      showNotification({ message: t.apiKeyError, type: 'error' });
      return;
    }

    setLoading(true);
    clearNotification();
    // Don't clear mealPlan here - preserve it on failure so user doesn't lose their previous plan
    const previousMealPlan = mealPlan;
    const controller = new AbortController();
    generateAbortRef.current = controller;
    userAbortedRef.current = false;

    const startedAt = performance.now();
    try {
      const plan = await generateRecipes(apiKey, itemsToUse, people, meals, diet, language, {
        spices: spicesToUse,
        appliances: appliancesToUse,
        styleWishes: styleWishesToUse,
        plannedRecipes: plannedRecipesToUse,
        ownRecipes,
        keptRecipes: pinnedRecipes,
        weather: forecast,
        errorTranslations: t.errors,
        externalSignal: controller.signal,
      });
      const durationMs = performance.now() - startedAt;
      announceMealPlan(previousMealPlan, commitMealPlan(plan), durationMs);
    } catch (err: unknown) {
      // User-initiated cancel: silently revert to ready state, keep previous plan
      if (userAbortedRef.current && err instanceof Error && err.name === 'AbortError') return;
      const message = err instanceof Error ? err.message : t.generateError;
      showNotification({ message, type: 'error' });
      // Previous meal plan is preserved - user can still see their last successful generation
    } finally {
      generateAbortRef.current = null;
      userAbortedRef.current = false;
      setLoading(false);
    }
  }, [pantryItems, spices, appliances, styleWishes, plannedRecipes, ownRecipes, pinnedRecipes, forecast, useCopyPaste, apiKey, people, meals, diet, language, t, setCopyPastePrompt, setShowCopyPasteDialog, showNotification, clearNotification, commitMealPlan, mealPlan, announceMealPlan]);

  const handleCancelGenerate = useCallback(() => {
    if (!generateAbortRef.current) return;
    userAbortedRef.current = true;
    generateAbortRef.current.abort();
  }, []);

  const handleCopyPasteSubmit = useCallback((response: string) => {
    setShowCopyPasteDialog(false);
    setLoading(true);
    clearNotification();
    const previousMealPlan = mealPlan;

    try {
      const plan = parseRecipeResponse(response, t.errors);
      announceMealPlan(previousMealPlan, commitMealPlan(plan));
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t.parseError;
      showNotification({ message, type: 'error' });
    } finally {
      setLoading(false);
    }
  }, [t.errors, t.parseError, commitMealPlan, clearNotification, showNotification, setShowCopyPasteDialog, mealPlan, announceMealPlan]);

  const handleCopyPasteCancel = useCallback(() => {
    setShowCopyPasteDialog(false);
  }, [setShowCopyPasteDialog]);

  const openReplaceDialog = useCallback((recipe: Recipe) => {
    setReplaceError(null);
    setReplaceTarget(recipe);
  }, []);

  const closeReplaceDialog = useCallback(() => {
    setReplaceTarget(null);
    setReplaceError(null);
  }, []);

  const handleCancelReplace = useCallback(() => {
    if (!replaceAbortRef.current) return;
    replaceUserAbortedRef.current = true;
    replaceAbortRef.current.abort();
  }, []);

  // Regenerate a single recipe in place. The discarded recipe's pantry slice
  // (its used items, with the amounts it actually consumed) becomes the pantry
  // for a 1-meal generation, so the kept recipes' allocations stay valid. The
  // user's preference rides along as a one-off style wish. On success the new
  // recipe takes the same grid slot and the shopping list is recomputed; on
  // failure or cancel the original recipe is left untouched.
  const handleReplaceSubmit = useCallback(async (preference: string) => {
    const target = replaceTarget;
    if (!target || !apiKey) return;

    setReplaceLoading(true);
    setReplaceError(null);
    const controller = new AbortController();
    replaceAbortRef.current = controller;
    replaceUserAbortedRef.current = false;

    const miniPantry = buildMiniPantry(target, pantryItems);
    const trimmed = preference.trim();
    const oneOffWishes = trimmed
      ? [...styleWishes, `Replacing the recipe "${target.title}".`, trimmed]
      : [...styleWishes, `Avoid recipes similar to "${target.title}".`];

    try {
      const plan = await generateRecipes(apiKey, miniPantry, people, 1, diet, language, {
        spices,
        appliances,
        styleWishes: oneOffWishes,
        errorTranslations: t.errors,
        externalSignal: controller.signal,
      });
      const newRecipe = plan.recipes[0];
      if (!newRecipe) throw new Error(t.errors.emptyResponse);
      // Force a fresh unique id so React keys and per-recipe image state can't
      // collide with a recipe the model happened to label identically.
      newRecipe.id = generateId();
      setMealPlan(prev => {
        if (!prev) return prev;
        const idx = prev.recipes.findIndex(r => r.id === target.id);
        if (idx === -1) return prev; // recipe was deleted while regenerating
        const recipes = [...prev.recipes];
        recipes[idx] = newRecipe;
        return { ...prev, recipes, shoppingList: recomputeShoppingList(recipes) };
      });
      setReplaceTarget(null);
    } catch (err: unknown) {
      // User-initiated cancel: dismiss the dialog, keep the old recipe intact.
      if (replaceUserAbortedRef.current && err instanceof Error && err.name === 'AbortError') {
        setReplaceTarget(null);
      } else {
        const message = err instanceof Error ? err.message : t.generateError;
        setReplaceError(message);
      }
    } finally {
      replaceAbortRef.current = null;
      replaceUserAbortedRef.current = false;
      setReplaceLoading(false);
    }
  }, [replaceTarget, apiKey, pantryItems, styleWishes, people, diet, language, spices, appliances, t.errors, t.generateError, setMealPlan]);


  if (viewRecipe) {
    // Allow image generation in standalone view only when the recipe is part
    // of the user's own meal plan — shared-link views have no persistence
    // target and there's no point letting visitors generate into the void.
    // The same goes for a recipe whose deletion is only waiting for its undo.
    const isOwnRecipe = viewRecipe.id !== pendingDeleteRecipeId && !!mealPlan?.recipes.some(r => r.id === viewRecipe.id);
    const canGenerateForView = canGenerateImages && isOwnRecipe;
    return (
      <div className="min-h-screen bg-bg-app p-8 flex flex-col items-center justify-center">
        <div className="max-w-2xl w-full">
          <RecipeCard
            recipe={viewRecipe}
            index={0}
            isStandalone
            wakeLock={wakeLock}
            onClose={closeFocusView}
            missingIngredientsMinimized={recipeMissingIngredientsMinimized}
            onToggleMissingIngredientsMinimize={handleToggleRecipeMissingIngredientsMinimize}
            onGenerateImage={canGenerateForView ? () => requestRecipeImage(viewRecipe) : undefined}
            onRemoveImage={isOwnRecipe ? () => recipeImage.remove(viewRecipe.id) : undefined}
            isImageLoading={recipeImage.isLoading(viewRecipe.id)}
            imageError={recipeImage.getError(viewRecipe.id)}
            imageUrl={recipeImage.getImageUrl(viewRecipe.id)}
          />
        </div>
        {canChat && (
          // Keyed: history can swap one recipe for another, and an unsent
          // question belongs to the recipe it was typed under.
          <RecipeChat
            key={chatKeyFor(viewRecipe)}
            recipe={viewRecipe}
            chat={recipeChat}
            spices={spices}
            appliances={appliances}
          />
        )}
        {/* Rendered in both branches: the focus view returns early, and its
            image button asks the same question the grid's does. */}
        {imageCostRecipe && (
          <ImageGenCostDialog
            onAccept={handleImageCostAccept}
            onCancel={() => setImageCostRecipe(null)}
          />
        )}
      </div>
    );
  }

  if (viewShoppingList) {
    return (
      <div className="min-h-screen bg-bg-app p-8 flex flex-col items-center justify-center">
        <div className="max-w-4xl w-full">
          {/* Keyed by content: history can swap one list for another, and the
              checkmarks are loaded on mount. */}
          <ShoppingList key={JSON.stringify(viewShoppingList)} items={viewShoppingList} isStandaloneView={true} onClose={closeFocusView} />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-20">
      {/* First tab stop of the document, so the header's controls can be
          skipped on every page load. */}
      <a href="#main-content" className="skip-link">{t.skipToContent}</a>
      {showWelcome && <WelcomeDialog onClose={handleCloseWelcome} />}
      {imageCostRecipe && (
        <ImageGenCostDialog
          onAccept={handleImageCostAccept}
          onCancel={() => setImageCostRecipe(null)}
        />
      )}
      {showCopyPasteDialog && (
        <CopyPasteDialog
          prompt={copyPastePrompt}
          onSubmit={handleCopyPasteSubmit}
          onCancel={handleCopyPasteCancel}
        />
      )}
      {replaceTarget && (
        <ReplaceRecipeDialog
          recipe={replaceTarget}
          isLoading={replaceLoading}
          error={replaceError}
          onSubmit={handleReplaceSubmit}
          onCancel={closeReplaceDialog}
          onCancelGenerate={handleCancelReplace}
        />
      )}

      <Header
        headerMinimized={headerMinimized}
        setHeaderMinimized={setHeaderMinimized}
        onShowHelp={handleShowHelp}
        onShowNotification={showNotification}
        onClearNotification={clearNotification}
        syncStatus={sync.status}
        notification={notification}
      />

      {/* tabIndex lets the skip link move focus here, scroll-mt clears the
          sticky header when the browser jumps to the anchor. */}
      <main id="main-content" tabIndex={-1} className="app-container flex flex-col gap-8 scroll-mt-24">
        {/* Input Section */}
        <section className="flex flex-col md:flex-row gap-12 md:items-start">
          <div className={`md:flex-1 md:max-w-sm md:min-w-0 space-y-6 relative z-10 ${mealPlan ? 'order-3 md:order-none' : ''}`}>
            <SettingsPanel
              ref={settingsPanelRef}
              optionsMinimized={optionsMinimized}
              setOptionsMinimized={setOptionsMinimized}
              loading={loading}
              handleGenerate={handleGenerate}
              onCancelGenerate={handleCancelGenerate}
              notification={notification}
              pinnedCount={pinnedRecipes.length}
            />

            <PantryInput
              ref={pantryInputRef}
              pantryItems={pantryItems}
              onAddPantryItem={addPantryItem}
              onRemovePantryItem={removePantryItem}
              onUpdatePantryItem={updatePantryItem}
              onEmptyPantry={emptyPantry}
              isMinimized={pantryMinimized}
              onToggleMinimize={handleTogglePantryMinimize}
              notification={notification}
              autoFocus={!mealPlan}
            />

            {/* Kitchen group: the switcher row and the left bracket line tie
                the spice rack and appliances panels to the active kitchen
                profile without indenting the panels themselves. */}
            <div className="relative">
              <div aria-hidden="true" className="absolute -left-3 top-1 bottom-1 w-1 rounded-full bg-primary/30" />
              <KitchenSwitcher
                kitchens={kitchenProfiles.kitchens}
                activeKitchen={kitchenProfiles.activeKitchen}
                forecast={forecast}
                onSwitch={kitchenProfiles.switchKitchen}
                onCreate={kitchenProfiles.createKitchen}
                onRename={kitchenProfiles.renameKitchen}
                onSetLocation={kitchenProfiles.setKitchenLocation}
                onDelete={kitchenProfiles.deleteKitchen}
              />

              <div className="mt-4 space-y-4">
                <SpiceRack
                  ref={spiceRackRef}
                  spices={spices}
                  onAddSpice={addSpice}
                  onRemoveSpice={removeSpice}
                  isMinimized={spiceRackMinimized}
                  onToggleMinimize={handleToggleSpiceRackMinimize}
                />

                <KitchenAppliances
                  ref={kitchenAppliancesRef}
                  appliances={appliances}
                  onAddAppliance={addAppliance}
                  onRemoveAppliance={removeAppliance}
                  isMinimized={kitchenAppliancesMinimized}
                  onToggleMinimize={handleToggleKitchenAppliancesMinimize}
                />
              </div>
            </div>
          </div>

          {mealPlan && <hr className="md:hidden order-2 border-t-2 border-primary/30" />}

          <div className={`md:flex-1 md:min-w-0 space-y-8 ${mealPlan ? 'order-1 md:order-none' : 'hidden md:block'}`}>
            {mealPlan ? (
              <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
                <ShoppingList
                  key={mealPlan.recipes[0]?.id ?? 'shopping-list'}
                  items={mealPlan.shoppingList}
                  isMinimized={shoppingListMinimized}
                  onToggleMinimize={handleToggleShoppingListMinimize}
                  onViewSingle={() => openShoppingListView(mealPlan.shoppingList)}
                  onClear={clearShoppingList}
                  onPersistErrorChange={setShoppingListCheckedPersistError}
                  notification={notification}
                />

                <div>
                  <h2 className="text-2xl font-bold mb-6 flex items-center gap-3">
                    <span className="bg-gradient-to-r from-primary to-secondary text-transparent bg-clip-text">
                      {t.menuTitle}
                    </span>
                  </h2>

                  {/* AI Disclaimer */}
                  <div className="mb-6 p-3 rounded-lg bg-white/30 dark:bg-black/30 backdrop-blur-sm border border-border-base/30">
                    <p className="text-xs text-text-muted leading-relaxed">
                      {t.aiDisclaimer}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 xl:grid-cols-2 gap-10">
                    {mealPlan.recipes.map((recipe, index) => (
                      <RecipeCard
                        key={recipe.id}
                        recipe={recipe}
                        index={index}
                        showOpenInNewTab={true}
                        onDelete={() => deleteRecipe(recipe.id)}
                        isPinned={pinnedRecipeIds.includes(recipe.id)}
                        onTogglePin={() => togglePin(recipe.id)}
                        onViewSingle={() => openRecipeView(recipe)}
                        missingIngredientsMinimized={recipeMissingIngredientsMinimized}
                        onToggleMissingIngredientsMinimize={handleToggleRecipeMissingIngredientsMinimize}
                        onGenerateImage={canGenerateImages ? () => requestRecipeImage(recipe) : undefined}
                        onReplace={canReplaceRecipes ? () => openReplaceDialog(recipe) : undefined}
                        onRemoveImage={() => recipeImage.remove(recipe.id)}
                        isImageLoading={recipeImage.isLoading(recipe.id)}
                        pendingDelete={pendingDeleteRecipeId === recipe.id}
                        deleteNotification={
                          pendingDeleteRecipeId === recipe.id &&
                          notification?.anchor === 'recipe' &&
                          notification?.anchorId === recipe.id
                            ? notification
                            : null
                        }
                        imageError={recipeImage.getError(recipe.id)}
                        imageUrl={recipeImage.getImageUrl(recipe.id)}
                      />
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="h-full min-h-[400px] flex flex-col items-center justify-center text-center text-text-muted p-8 border-2 border-dashed border-border-base/30 rounded-xl bg-white/20">
                <div className="bg-white/40 p-6 rounded-full mb-4">
                  <Sparkles size={48} className="text-primary/50" />
                </div>
                <h3 className="text-xl font-semibold mb-2">{t.ready}</h3>
                <p className="max-w-md">{t.readyDesc}</p>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}

export default App;
