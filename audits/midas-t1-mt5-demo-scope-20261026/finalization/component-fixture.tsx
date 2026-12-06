// Browser-only rendering of the real component, not an authenticated E2E proof.
import { createRoot } from 'react-dom/client';
import MidasModesPanel from '../../../src/components/ai/MidasModesPanel';
import { buildMidasModesView } from '../../../src/lib/ai/midas-mode-adapters';

createRoot(document.getElementById('root')!).render(<MidasModesPanel view={buildMidasModesView(null)} />);
