export declare const BUNDLE_FINGERPRINT_FILENAME: string;
export declare function isBundleFingerprint(value: unknown): value is string;
export declare function runtimeFingerprintFiles(root: string): Promise<string[]>;
export declare function computeRuntimeFingerprint(root: string): Promise<string>;
export declare function readBundleFingerprint(runtimeRoot: string): Promise<string | null>;
