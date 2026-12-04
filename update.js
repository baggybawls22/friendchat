// Updates. When FriendChat opens and a new version exists, a full screen shows it
// downloading and installing, then the app reopens on its own (Skip for now is there
// if you're in a hurry). Updates found while you're using the app show a small
// box instead: Restart now installs it, Later installs it when you close the app.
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

  // ----- Updating right when the app opens -----
  const screen = $('update-screen');
  window.appUpdate.onState((st) => {
    if (!st) return;
    if (st.phase === 'failed') {
      if (!screen.classList.contains('hidden')) toast("Couldn't update right now. FriendChat will try again later.");
      screen.classList.add('hidden');
      return;
    }
    if (window.skipIntro) window.skipIntro();      // the update screen takes over from the dragon
    screen.classList.remove('hidden');
    $('update-title').textContent = st.phase === 'installing' ? 'Installing FriendChat ' + st.version : 'Updating FriendChat';
    $('update-sub').textContent = st.phase === 'installing'
      ? 'FriendChat will close and open again on its own in a few seconds.'
      : `Downloading version ${st.version}. This only takes a moment.`;
    const pct = st.phase === 'installing' ? 100 : st.percent || 0;
    $('update-fill').style.width = pct + '%';
    $('update-pct').textContent = st.phase === 'installing' ? 'Installing...' : pct ? pct + '%' : 'Starting download...';
    $('update-skip').classList.toggle('hidden', st.phase === 'installing');
  });
  $('update-skip').addEventListener('click', () => {
    screen.classList.add('hidden');
    window.appUpdate.skip();
    toast('The update will finish in the background and install next time you close FriendChat.');
  });
})();
