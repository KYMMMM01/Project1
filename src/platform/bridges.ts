/**
 * Runtime bridges for the two platforms whose SDKs are npm packages: Apps in Toss (@apps-in-toss/web-framework, NOT a dependency
 * of this repo; see README.md for its wiring) and Capacitor (@capacitor-community/admob, @capacitor/preferences, @capacitor/app,
 * RevenueCat; dependencies since 2026-11-11, imported by the Capacitor adapter in the store build only). The adapters are written
 * against the small typed interfaces below, so the tests can hand in their own objects and an adapter degrades to "unavailable"
 * while a bridge is missing.
 *
 * This file is tiny and shared by every build; it holds types and two registration slots only.
 */

// ----- Apps in Toss ----------------------------------------------------------------------------
// Docs: https://developers-apps-in-toss.toss.im/documentation/sdk/domains-api/ads/ (GoogleAdMob.*,
// loadFullScreenAd/showFullScreenAd), .../iap/ (IAP.*), .../storage, .../game/, authentication/hash-key

export type TossShowAdEvent =
  | { type: 'requested' }
  | { type: 'show' }
  | { type: 'impression' }
  | { type: 'clicked' }
  | { type: 'dismissed' }
  | { type: 'failedToShow' }
  | { type: 'userEarnedReward'; data: { unitType: string; unitAmount: number } };

export interface TossLoadAdParams {
  options: { adGroupId: string };
  onEvent: (event: { type: 'loaded'; data?: unknown }) => void;
  onError: (error: unknown) => void;
}

export interface TossShowAdParams {
  options: { adGroupId: string };
  onEvent: (event: TossShowAdEvent) => void;
  onError: (error: unknown) => void;
}

/** A Toss API function: callable, with the documented `isSupported()` probe attached. */
export type TossAdFn<P> = ((params: P) => () => void) & { isSupported?: () => boolean };

export interface TossIapCreateOrderParams {
  options: {
    sku: string;
    /** Called after payment to grant the product; resolve true when granted. Receives the order id. */
    processProductGrant: (arg: { orderId: string }) => boolean | Promise<boolean>;
  };
  onEvent: (event: { type: 'success'; data: { orderId: string } & Record<string, unknown> }) => void;
  onError: (error: unknown) => void;
}

/** Mirrors the SDK surface; the adapter uses the AdMob pair (full-screen ads are portal-only, GDD 8.1). */
export interface TossBridge {
  GoogleAdMob?: {
    loadAppsInTossAdMob: TossAdFn<TossLoadAdParams>;
    showAppsInTossAdMob: TossAdFn<TossShowAdParams>;
  };
  loadFullScreenAd?: TossAdFn<TossLoadAdParams>;
  showFullScreenAd?: TossAdFn<TossShowAdParams>;
  IAP?: {
    createOneTimePurchaseOrder: (params: TossIapCreateOrderParams) => () => void;
    getPendingOrders: () => Promise<{ orders: Array<{ orderId: string; sku: string; paymentCompletedDate?: string }> }>;
    completeProductGrant: (arg: { params: { orderId: string } }) => Promise<boolean>;
    /** Completed and refunded orders, first page only (the web SDK takes no cursor). Toss app 5.231.0+. */
    getCompletedOrRefundedOrders?: () => Promise<{
      hasNext?: boolean;
      nextKey?: string | null;
      orders: Array<{ orderId: string; sku: string; status: 'COMPLETED' | 'REFUNDED'; date?: string }>;
    }>;
    /** Shape not verified; used only to show localised prices when present. */
    getProductItemList?: () => Promise<{ products?: Array<{ sku: string; displayAmount?: string }> }>;
  };
  Storage?: {
    getItem(key: string): Promise<string | null>;
    setItem(key: string, value: string): Promise<void>;
    removeItem(key: string): Promise<void>;
  };
  getUserKeyForGame?: () => Promise<{ type: 'HASH'; hash: string } | 'INVALID_CATEGORY' | 'ERROR' | undefined>;
  submitGameCenterLeaderBoardScore?: (params: { score: string }) => Promise<unknown>;
}

let tossBridge: TossBridge | null = null;

/** Hand the Toss SDK module (`import * as ait from '@apps-in-toss/web-framework'`) to the adapter. Call before initPlatform(). */
export function registerTossBridge(bridge: TossBridge | null): void {
  tossBridge = bridge;
}

export function getTossBridge(): TossBridge | null {
  return tossBridge;
}

// ----- Capacitor -------------------------------------------------------------------------------
// Docs: https://github.com/capacitor-community/admob (AdMob, RewardAdPluginEvents),
// https://capacitorjs.com/docs/apis/preferences, https://capacitorjs.com/docs/apis/app

export interface CapListenerHandle {
  remove(): Promise<void> | void;
}

/** What the consent (UMP) calls answer; `status` is 'REQUIRED' | 'NOT_REQUIRED' | 'OBTAINED' | 'UNKNOWN'. */
export interface CapConsentInfo {
  status: string;
  isConsentFormAvailable?: boolean;
  canRequestAds: boolean;
}

export interface CapAdMob {
  initialize(options?: { initializeForTesting?: boolean; testingDevices?: string[] }): Promise<void>;
  requestConsentInfo?(): Promise<CapConsentInfo>;
  showConsentForm?(): Promise<CapConsentInfo>;
  prepareRewardVideoAd(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showRewardVideoAd(options?: { adId?: string }): Promise<{ type?: string; amount?: number } | undefined>;
  prepareInterstitial(options: { adId: string; isTesting?: boolean }): Promise<unknown>;
  showInterstitial(options?: { adId?: string }): Promise<unknown>;
  addListener(event: string, cb: (info: unknown) => void): Promise<CapListenerHandle> | CapListenerHandle;
}

export interface CapPreferences {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

export interface CapApp {
  addListener(
    event: 'appStateChange',
    cb: (state: { isActive: boolean }) => void,
  ): Promise<CapListenerHandle> | CapListenerHandle;
  addListener(event: 'backButton', cb: (state: { canGoBack: boolean }) => void): Promise<CapListenerHandle> | CapListenerHandle;
  /** Android: the activity's own onPause / onResume. */
  addListener(event: 'pause' | 'resume', cb: () => void): Promise<CapListenerHandle> | CapListenerHandle;
  exitApp?(): Promise<void>;
  /** Android: moveTaskToBack, what Back does on Android's own home screen. */
  minimizeApp?(): Promise<void>;
}

/** RevenueCat's CustomerInfo: only `nonSubscriptionTransactions` is used (14.x: transactionIdentifier, productIdentifier). */
export interface CapCustomerInfo {
  nonSubscriptionTransactions?: Array<{
    transactionIdentifier?: string;
    transactionId?: string;
    productIdentifier?: string;
    productId?: string;
    /** ISO 8601. */
    purchaseDate?: string;
  }>;
}

/** `restorePurchases()` returns the CustomerInfo; some plugin versions wrap it in `{ customerInfo }`. */
export type CapRestoreResult = CapCustomerInfo | { customerInfo: CapCustomerInfo };

/** RevenueCat (@revenuecat/purchases-capacitor 14), the slice the adapter uses (checked against its type definitions). */
export interface CapPurchases {
  configure?(options: { apiKey: string }): Promise<void>;
  restorePurchases(): Promise<CapRestoreResult>;
  /** The cached customer info (no store restore). */
  getCustomerInfo?(): Promise<CapRestoreResult>;
  /** `type`: 'SUBSCRIPTION' (the default on Android) or 'NON_SUBSCRIPTION'. */
  getProducts(options: { productIdentifiers: string[]; type?: string }): Promise<{
    products: Array<{ identifier: string; priceString?: string }>;
  }>;
  purchaseStoreProduct(options: { product: unknown }): Promise<{
    productIdentifier?: string;
    transaction?: { transactionIdentifier?: string };
  }>;
}

/** The game's own Play Games Services v2 plugin, achievements only (android/app/src/main/java/com/bulssistudio/meowguard/PlayGamesPlugin.java). */
export interface CapPlayGames {
  isAuthenticated(): Promise<{ available: boolean; authenticated: boolean }>;
  signIn(): Promise<{ available: boolean; authenticated: boolean }>;
  getPlayer(): Promise<{ playerId: string; displayName: string }>;
  unlockAchievement(options: { id: string }): Promise<{ available: boolean }>;
  incrementAchievement(options: { id: string; steps: number }): Promise<{ available: boolean }>;
  showAchievements(): Promise<void>;
}

/** The game's own Play update check (android/app/src/main/java/com/bulssistudio/meowguard/AppUpdatePlugin.java). */
export interface CapAppUpdate {
  check(): Promise<{ available: boolean }>;
  openStore(): Promise<void>;
}

export interface CapacitorPlugins {
  AdMob?: CapAdMob;
  PlayGames?: CapPlayGames;
  AppUpdate?: CapAppUpdate;
  Preferences?: CapPreferences;
  App?: CapApp;
  Purchases?: CapPurchases;
}

/** Plugin event names, overridable with the package's own enums (RewardAdPluginEvents etc.). */
export interface CapAdMobEvents {
  rewardLoaded: string;
  rewardFailedToLoad: string;
  rewardFailedToShow: string;
  rewardDismissed: string;
  rewardRewarded: string;
}

let capPlugins: CapacitorPlugins | null = null;
let capEvents: Partial<CapAdMobEvents> = {};

/**
 * Explicit alternative to the `window.Capacitor.Plugins` lookup: pass the imported plugin objects
 * (and optionally the event names from the packages' enums).
 */
export function registerCapacitorPlugins(plugins: CapacitorPlugins | null, events?: Partial<CapAdMobEvents>): void {
  capPlugins = plugins;
  capEvents = { ...events };
}

export function getCapacitorPlugins(): CapacitorPlugins | null {
  if (capPlugins) return capPlugins;
  try {
    const cap = (globalThis as { Capacitor?: { Plugins?: CapacitorPlugins } }).Capacitor;
    return cap?.Plugins ?? null;
  } catch {
    return null;
  }
}

export function getCapacitorAdMobEvents(): Partial<CapAdMobEvents> {
  return capEvents;
}
