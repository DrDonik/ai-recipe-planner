/**
 * Centralized constants for the application.
 * Prevents magic strings scattered throughout the codebase.
 */

/**
 * LocalStorage keys used for persisting user data and preferences.
 */
export const STORAGE_KEYS = {
    API_KEY: 'gemini_api_key',
    USE_COPY_PASTE: 'use_copy_paste',
    API_KEY_WARNING_SEEN: 'api_key_warning_seen',
    SPICE_RACK: 'spice_rack_items',
    PEOPLE_COUNT: 'people_count',
    MEALS_COUNT: 'meals_count',
    DIET_PREFERENCE: 'diet_preference',
    STYLE_WISHES: 'style_wishes',
    PLANNED_RECIPES: 'planned_recipes',
    /* Full recipe texts the user brought along (photographed or pasted), each
       planned as one of the meals. Kept separate from PLANNED_RECIPES, which
       holds short dish names: the two are entered and rendered in one section
       but carry different lengths and a different prompt block. */
    OWN_RECIPES: 'own_recipes',
    LANGUAGE: 'language',
    HEADER_MINIMIZED: 'header_minimized',
    OPTIONS_MINIMIZED: 'options_minimized',
    PANTRY_MINIMIZED: 'pantry_minimized',
    SPICE_RACK_MINIMIZED: 'spice_rack_minimized',
    KITCHEN_APPLIANCES: 'kitchen_appliances_items',
    KITCHEN_APPLIANCES_MINIMIZED: 'kitchen_appliances_minimized',
    KITCHENS: 'kitchens',
    ACTIVE_KITCHEN_ID: 'active_kitchen_id',
    SHOPPING_LIST_MINIMIZED: 'shopping_list_minimized',
    RECIPE_MISSING_INGREDIENTS_MINIMIZED: 'recipe_missing_ingredients_minimized',
    SHOPPING_LIST_CHECKED: 'shopping_list_checked',
    SHOPPING_LIST_CHECKED_SHARED: 'shopping_list_checked_shared',
    MEAL_PLAN: 'meal_plan',
    PINNED_RECIPE_IDS: 'pinned_recipe_ids',
    WELCOME_DISMISSED: 'welcome_dismissed',
    PANTRY_ITEMS: 'pantry_items',
    GIST_TOKEN: 'gist_sync_token',
    GIST_ID: 'gist_sync_id',
    SYNC_UPDATED_AT: 'sync_updated_at',
    /* Set to 'false' when sync is switched off while the token is deliberately
       kept. Absent means on, so devices configured before this existed keep
       syncing. Never listed in SYNCED_STORAGE_KEYS: switching sync off here
       must not switch it off everywhere else. */
    SYNC_ENABLED: 'sync_enabled',
    GIST_TOKEN_WARNING_SEEN: 'gist_token_warning_seen',
    STORAGE_TIPS_CACHE: 'storage_tips_cache',
    PHOTO_PRIVACY_ACK: 'photo_privacy_ack',
    /* Acknowledged once, on the first click of a Generate-image button: the
       counterpart of PHOTO_PRIVACY_ACK. Sticky across key changes — it records
       that the user understands images are billed, which a new key does not
       undo. */
    IMAGE_GEN_ACK: 'image_gen_ack',
    /* Set when a generation attempt identifies the stored key as free-tier
       (image quota 0). A property of the key, not of the user, so
       SettingsContext clears it whenever the key changes. */
    IMAGE_GEN_UNSUPPORTED: 'image_gen_unsupported',
    /* Pre-1.14 opt-in switch for image generation, replaced by the two keys
       above. Read once to carry an existing opt-in over as the acknowledgement
       so those users are not asked again. */
    LEGACY_IMAGE_GEN_ENABLED: 'image_gen_enabled',
    WEATHER_CACHE: 'weather_cache',
} as const;

/**
 * LocalStorage keys that participate in Gist-based multi-device sync.
 * Device-local state (panel collapse, API key, welcome dismissed, language UI)
 * is intentionally excluded.
 */
export const SYNCED_STORAGE_KEYS: readonly string[] = [
    STORAGE_KEYS.PANTRY_ITEMS,
    STORAGE_KEYS.SPICE_RACK,
    STORAGE_KEYS.KITCHEN_APPLIANCES,
    STORAGE_KEYS.KITCHENS,
    STORAGE_KEYS.ACTIVE_KITCHEN_ID,
    STORAGE_KEYS.PEOPLE_COUNT,
    STORAGE_KEYS.MEALS_COUNT,
    STORAGE_KEYS.DIET_PREFERENCE,
    STORAGE_KEYS.STYLE_WISHES,
    STORAGE_KEYS.PLANNED_RECIPES,
    STORAGE_KEYS.OWN_RECIPES,
    STORAGE_KEYS.MEAL_PLAN,
    STORAGE_KEYS.PINNED_RECIPE_IDS,
    STORAGE_KEYS.SHOPPING_LIST_CHECKED,
    STORAGE_KEYS.STORAGE_TIPS_CACHE,
] as const;

/**
 * URL query parameter names for sharing functionality.
 *
 * `r` / `l` carry the compressed payload every link is written in now. The
 * legacy names carry the uncompressed one and are only ever read: links in that
 * format live on in chats and notes, and must keep opening.
 */
export const URL_PARAMS = {
    RECIPE: 'r',
    SHOPPING_LIST: 'l',
    LEGACY_RECIPE: 'recipe',
    LEGACY_SHOPPING_LIST: 'shoppingList',
} as const;

/**
 * API configuration for the LLM service.
 */
export const API_CONFIG = {
    BASE_URL: 'https://generativelanguage.googleapis.com/v1beta/models',
    MODEL: 'gemini-3.6-flash',
    IMAGE_MODEL: 'gemini-nano-banana-2.1',
    TIMEOUT_MS: 60000,
    /**
     * Meal-plan generation gets its own budget: its duration scales with the
     * number of recipes requested, and the setting allows up to ten, so the
     * 60s that suffices for a storage tip or a single image is regularly
     * exceeded from about six recipes on. Generous rather than tuned — the
     * generate button doubles as a cancel button while a plan is running, so
     * a long ceiling never leaves the user stuck.
     */
    PLAN_TIMEOUT_MS: 180000,
    KEY_URL: 'https://aistudio.google.com/app/apikey',
} as const;

/**
 * Open-Meteo configuration. No API key required; the free tier is CC BY 4.0
 * for non-commercial use, which is why the location editor credits it.
 */
export const OPEN_METEO = {
    GEOCODING_URL: 'https://geocoding-api.open-meteo.com/v1/search',
    FORECAST_URL: 'https://api.open-meteo.com/v1/forecast',
    ATTRIBUTION_URL: 'https://open-meteo.com/',
    /** Days summarized into the weather hint. */
    FORECAST_DAYS: 4,
    TIMEOUT_MS: 8000,
    /** Cached forecasts older than this are refreshed in the background. */
    STALE_MS: 3 * 60 * 60 * 1000,
    /** Beyond this a cached forecast is dropped rather than used. */
    MAX_AGE_MS: 24 * 60 * 60 * 1000,
    /** Cache entries kept (one per location); oldest are evicted first. */
    MAX_CACHE_ENTRIES: 8,
} as const;

/**
 * GitHub Gist API configuration for multi-device sync.
 */
export const GIST_API = {
    BASE_URL: 'https://api.github.com/gists',
    FILENAME: 'ai-recipe-planner.json',
    TIMEOUT_MS: 15000,
    PUSH_DEBOUNCE_MS: 3000,
    TOKEN_URL: 'https://github.com/settings/tokens',
} as const;

/**
 * Default values for user settings.
 */
export const DEFAULTS = {
    /* Stored for a pantry item entered without an amount. It goes into the
       prompt as is; the UI shows `t.unspecifiedAmount` in its place. */
    PANTRY_AMOUNT: 'some',
    PEOPLE_COUNT: 2,
    MEALS_COUNT: 3,
    DIET: 'Flexitarian',
    LANGUAGE: 'English',
} as const;

/**
 * Input validation constraints.
 */
export const VALIDATION = {
    MAX_INPUT_LENGTH: 200,
    /* A brought-along recipe is a whole page of text, not a field. Long enough
       for a two-page recipe transcribed in one go, short enough that a handful
       of them cannot crowd out the rest of the prompt. */
    MAX_RECIPE_LENGTH: 4000,
} as const;
