/// <reference types="vite/client" />

/** Build-Variante (build-flavor.ts): true nur in der Entwicklerversion (ITCS_DEV.exe, Vite-Entwicklungsserver) */
declare const __ITCS_DEV__: boolean;
/** 'dev' oder 'release' */
declare const __ITCS_FLAVOR__: 'dev' | 'release';
