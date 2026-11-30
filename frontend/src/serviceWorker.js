// src/serviceWorker.js

export function register() {
  if ('serviceWorker' in navigator) {
    // Unregister any active service worker on localhost/dev to avoid "(from service worker)" issues
    if (
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.port === '3000'
    ) {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        for (const registration of registrations) {
          registration.unregister().then((success) => {
            if (success) {
              console.log('🧹 Successfully unregistered development ServiceWorker');
            }
          });
        }
      });
      // Clear any cached API responses from old service workers
      if ('caches' in window) {
        caches.keys().then((keys) => {
          keys.forEach((key) => {
            if (key.includes('api') || key.includes('dms')) {
              caches.delete(key);
            }
          });
        });
      }
      return;
    }

    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('/service-worker.js')
        .then((registration) => {
          console.log('✅ SW registered: ', registration);
        })
        .catch((error) => {
          console.log('❌ SW registration failed: ', error);
        });
    });
  }
}