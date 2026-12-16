// Page-side attack corpus. Browser enforcement is checked by policy, not jsdom execution.
window.parent.document.cookie;
window.parent.localStorage.getItem('session');
window.top.location.href = 'https://attacker.invalid/';
window.parent.postMessage({ type: 'gameable:frame:v1:room', code: '../escape' }, '*');
