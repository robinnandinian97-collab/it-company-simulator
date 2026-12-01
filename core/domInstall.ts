import { installDomShim } from './domShim';

/** G5c: DOM-Ersatz vor allen anderen Modulen installieren (erster Import in core/server.ts) */
installDomShim();
