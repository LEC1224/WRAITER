import { request } from './api.js';

const post = (path, body) => request('/api/social/' + path, { method: 'POST', body });
export const socialActions = {
  providers: () => request('/api/social/providers'), methods: () => request('/api/social/methods'),
  proof: password => post('password-proof', { password }), unlink: provider => post('unlink', { provider }),
  async start(provider, intent) {
    const params = new URLSearchParams(location.search);
    const popup = intent !== 'signin' && window.open('about:blank', '_blank', 'popup,width=640,height=760');
    if (intent !== 'signin' && !popup) throw new Error('Allow a pop-up for this site to connect or confirm your sign-in.');
    try {
      if (popup) { popup.opener = null; popup.document.title = 'WRAITER sign-in'; }
      const { url } = await post('start', { provider, intent, document: params.get('document'), admin: params.get('next') === 'admin' });
      if (popup) popup.location.replace(url); else location.assign(url);
    } catch (error) { if (popup) popup.close(); throw error; }
  }
};
