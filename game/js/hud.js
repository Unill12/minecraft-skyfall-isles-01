// The HUD: goal, counters, lives, the gravity badge and the altitude gauge, plus the overlay screens.
// Text is at least 14px and never colour-only: every state also carries a word and a shape.
window.SF = window.SF || {};
SF.hud = (function () {
  const cfg = SF.config;
  const B = SF.blocks;
  const el = {};
  let lastHotbar = '';

  function init() {
    const ids = ['shards', 'shardsGoal', 'mined', 'placed', 'alt', 'gravWord', 'lives',
      'gravityBox', 'gravityArrow', 'gravityLabel', 'gravityHint', 'marker', 'seam', 'bandUp', 'bandDown',
      'hotbar', 'crosshair', 'breakArc', 'title', 'dead', 'gameover', 'win',
      'deadCause', 'deadCount', 'overCause', 'overScore', 'winScore', 'vignette', 'flash'];
    for (const id of ids) el[id] = document.getElementById(id);
    el.shardsGoal.textContent = String(cfg.shardsToWin);
    const seamPct = (cfg.seamY / cfg.sizeY) * 100;
    el.seam.style.bottom = seamPct.toFixed(1) + '%';
    el.bandUp.style.bottom = seamPct.toFixed(1) + '%';
    el.bandUp.style.top = '0';
    el.bandUp.style.height = 'auto';
    el.bandDown.style.bottom = '0';
    el.bandDown.style.top = 'auto';
    el.bandDown.style.height = seamPct.toFixed(1) + '%';
    buildHotbarIcons();
    buildLives();
  }

  // The altitude gauge is windowed on the world: 0 at the bottom of the isles, 1 at the top.
  const setGauge = (y) => {
    const max = cfg.voidAbove + 4;
    const f = Math.max(0, Math.min(1, (y - cfg.voidBelow) / (max - cfg.voidBelow)));
    el.marker.style.bottom = `calc(${(f * 100).toFixed(1)}% - 3px)`;
  };

  function buildLives() {
    el.lives.textContent = '';
    for (let i = 0; i < cfg.maxLives; i++) {
      const s = document.createElement('span');
      s.className = 'life';
      el.lives.appendChild(s);
    }
  }

  function buildHotbarIcons() {
    const atlas = SF.renderer.atlas;
    if (!atlas) return;
    el.hotbar.textContent = '';
    B.placeable.forEach((id, i) => {
      const slot = document.createElement('div');
      slot.className = 'slot';
      slot.dataset.id = String(id);
      const keys = document.createElement('div');
      keys.className = 'keys';
      keys.textContent = String(i + 1);
      const swatch = document.createElement('div');
      swatch.className = 'swatch';
      swatch.style.backgroundImage = `url(${B.iconDataURL(atlas, id)})`;
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = B.name(id);
      const count = document.createElement('div');
      count.className = 'count';
      count.textContent = '0';
      slot.append(keys, swatch, name, count);
      el.hotbar.appendChild(slot);
    });
  }

  function update(p) {
    el.shards.textContent = String(p.shards);
    el.mined.textContent = String(p.mined);
    el.placed.textContent = String(p.placed);
    el.alt.textContent = String(Math.round(p.y));
    setGauge(p.y);
    const up = p.gravityUp;
    el.gravWord.textContent = up ? 'pulls you up' : 'holds you down';
    el.gravityBox.className = 'panel ' + (up ? 'up' : 'down');
    el.gravityArrow.textContent = up ? '\u2191' : '\u2193';
    el.gravityLabel.textContent = up ? 'REVERSED' : 'NORMAL';
    el.gravityHint.textContent = up
      ? (p.onGround ? 'standing on the isle ceiling' : 'falling up \u00b7 the isles are the ceiling')
      : 'held down onto the warm ground';
    el.vignette.classList.toggle('on', up);
    const sprites = el.lives.querySelectorAll('.life');
    sprites.forEach((s, i) => s.classList.toggle('spent', i >= p.lives));

    const sig = B.placeable.map((id) => (p.inv[id] || 0)).join(',') + '|' + p.selected;
    if (sig !== lastHotbar) {
      lastHotbar = sig;
      const slots = el.hotbar.querySelectorAll('.slot');
      slots.forEach((slot, i) => {
        const id = B.placeable[i];
        slot.classList.toggle('chosen', i === p.selected);
        slot.querySelector('.count').textContent = String(p.inv[id] || 0);
      });
    }
  }

  function setBreak(progress, hasTarget) {
    el.crosshair.classList.toggle('hit', hasTarget);
    if (progress > 0) {
      el.breakArc.classList.add('on');
      el.breakArc.style.background = `conic-gradient(rgba(255,180,112,0.55) ${Math.round(progress * 360)}deg, rgba(255,255,255,0) 0deg)`;
    } else {
      el.breakArc.classList.remove('on');
    }
  }

  function show(name) {
    for (const key of ['title', 'dead', 'gameover', 'win']) {
      el[key].classList.toggle('hidden', key !== name);
    }
    // The cover is the world and the title alone: no HUD plates over it.
    document.getElementById('hud').style.visibility = name === 'title' ? 'hidden' : 'visible';
    // Aiming furniture belongs to play only, never over a death banner.
    const playOnly = name === null ? 'visible' : 'hidden';
    for (const id of ['crosshair', 'breakArc', 'hint']) document.getElementById(id).style.visibility = playOnly;
  }

  function flash(seconds) {
    el.flash.style.transition = 'none';
    el.flash.style.opacity = '0.55';
    requestAnimationFrame(() => {
      el.flash.style.transition = `opacity ${seconds}s ease-out`;
      el.flash.style.opacity = '0';
    });
  }

  return { init, update, setBreak, show, flash, el };
})();
