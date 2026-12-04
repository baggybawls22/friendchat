// Shows a bar when a new version of FriendChat has downloaded.
// Restart now installs it right away. Later installs it next time you close the app.
(function () {
  if (!window.appUpdate) return;
  const bar = $('update-bar');

  window.appUpdate.version().then((v) => { $('app-version').textContent = 'Version ' + v; }).catch(() => {});

  window.appUpdate.onReady((version) => {
    $('update-text').textContent = `FriendChat ${version} is ready.`;
    bar.classList.remove('hidden');
  });

  $('update-now').addEventListener('click', async () => {
    if (typeof currentCall !== 'undefined' && currentCall) {
      const ok = await askConfirm('Restart now?', "You're in a call. Restarting will hang up.", 'Restart');
      if (!ok) return;
      endCall('ended', null);
    }
    $('update-now').disabled = true;
    $('update-text').textContent = 'Installing...';
    const started = await window.appUpdate.install();
    if (!started) { $('update-now').disabled = false; $('update-text').textContent = "Couldn't install the update. It will install when you close FriendChat."; }
  });

  $('update-later').addEventListener('click', () => bar.classList.add('hidden'));
})();
