export type AppControlMode = 'off' | 'recommended' | 'mandatory_store' | 'mandatory_ota' | 'maintenance';

export type NativeReleasePolicy = {
  minimumApplicationVersion: string | null;
  minimumBuildNumber?: number | null;
  minimumVersionCode?: number | null;
  latestApplicationVersion: string | null;
  latestBuildNumber?: number | null;
  latestVersionCode?: number | null;
  storeUrl: string | null;
  requiredRuntimeVersion: string | null;
  /**
   * Legacy v1 compatibility field. App Control v2 never gates a running OTA
   * by exact Update ID equality.
   */
  requiredUpdateId: string | null;
  /**
   * App Control v2 OTA floor. A running compatible OTA older than this
   * timestamp can be required to update.
   */
  minimumOtaCreatedAt: number | null;
  /**
   * Explicitly blocked EAS Update IDs. This is intended for known-bad OTAs,
   * not normal release selection.
   */
  blockedUpdateIds: string[];
};

export type AppControlPolicy = {
  schemaVersion: 1 | 2;
  status: 'draft' | 'published' | 'archived';
  mode: AppControlMode;
  ios: NativeReleasePolicy;
  android: NativeReleasePolicy;
  web: { minimumPortalRevision: number | null; maintenanceEnabled: boolean };
  message: { en: string; ar: string };
  effectiveAt: number | null;
  expiresAt: number | null;
  gracePeriodMinutes: number;
  allowOfflineGrace: boolean;
  revision: number;
  basePublishedRevision?: number;
  requiredConfirmation?: string;
  advertisementIdsByRole?: Record<string, string[]>;
  advertisementRoutingRevision?: number;
};

export type AppControlAdvertisement = {
  id: string;
  status: 'draft' | 'published' | 'paused' | 'archived';
  type: string;
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  imageUrl: string | null;
  destinationUrl: string | null;
  platforms: string[];
  placements: string[];
  allowedRoles: string[];
  priority: number;
  startsAt: number | null;
  endsAt: number | null;
  dismissible: boolean;
  maximumImpressions: number | null;
  revision: number;
};

export type LegacyAppVersionControl = {
  forceUpdate: boolean;
  minimumIosBuildNumber: number;
  minimumAndroidVersionCode: number;
  iosStoreUrl: string | null;
  androidStoreUrl: string | null;
  message: string;
  latestVersionName: string;
  appControlRevision: number;
  managedByAppControl: boolean;
  updatedAt?: unknown;
};


export type AppControlAdsSettings = {
  enabled: boolean;
  revision: number;
  source: 'appSettings/ads' | 'default';
  updatedAt?: unknown;
  updatedBy?: unknown;
};

export type AppControlSnapshot = {
  runtime: AppControlPolicy | null;
  draft: AppControlPolicy | null;
  runtimeSource?: 'appControlRuntime/current' | 'settings/appVersionControl' | 'none';
  legacyVersionControl?: LegacyAppVersionControl | null;
  adsSettings: AppControlAdsSettings;
  history: AppControlPolicy[];
  advertisementDrafts: AppControlAdvertisement[];
  advertisements: AppControlAdvertisement[];
  advertisementHistory: AppControlAdvertisement[];
  knownReleases: Array<Record<string, any>>;
};

export type PolicyValidation = {
  valid: boolean;
  errors: string[];
  warnings: string[];
  requiresCriticalConfirmation: boolean;
};
