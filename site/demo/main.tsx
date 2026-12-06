import { createRoot } from 'react-dom/client'
import { Demo } from './Demo'

// Mounts the demo in the hero's stage. `?still` (index.html adds the class)
// shows its poster frame instead of playing, for screenshots and social images.
// data-quick on the host holds less between beats, for the cut (video/demo/studio.html).
const host = document.getElementById('demo')
if (host) createRoot(host).render(<Demo still={document.documentElement.classList.contains('still')} quick={'quick' in host.dataset} />)
