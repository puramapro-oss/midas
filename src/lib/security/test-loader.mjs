// Isolated Node test resolver. Never loaded by the application.
import { register } from 'node:module';
register(new URL('./test-resolver.mjs', import.meta.url));
