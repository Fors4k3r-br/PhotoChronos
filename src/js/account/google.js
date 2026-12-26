import { registerPlugin } from '@capacitor/core';

const CLIENT = '464326940227-uqb8vnaelk3kvo4vkakbf1mklraf8tdr.apps.googleusercontent.com';
const native = registerPlugin('PhotoKairosGoogle');
export const signInAndroid = () => native.signIn({ clientId: CLIENT });
export const signOutAndroid = () => native.signOut();

let initialized = false;
export async function showGoogleButton(element, callback) {
  if (!window.google?.accounts?.id) {
    await new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const failed = () => {
        clearTimeout(timer);
        script.remove();
        reject(new Error('Google indisponível'));
      };
      const timer = setTimeout(failed, 15000);
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.onload = () => { clearTimeout(timer); resolve(); };
      script.onerror = failed;
      document.head.append(script);
    });
  }
  const id = window.google.accounts.id;
  if (!initialized) {
    id.initialize({ client_id: CLIENT, auto_select: false, callback: response => callback(response.credential) });
    initialized = true;
  }
  element.replaceChildren();
  id.renderButton(element, { theme: 'outline', size: 'large', locale: 'pt-BR', text: 'signin_with' });
}
