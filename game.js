(() => {
  "use strict";

  // ===== DOM References =====
  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const overlays = {
    main: document.getElementById("main-menu"),
    levels: document.getElementById("level-menu"),
    how: document.getElementById("how-menu"),
    pause: document.getElementById("pause-menu"),
    victory: document.getElementById("victory-menu"),
    gameover: document.getElementById("gameover-menu"),
  };

  const hud = document.getElementById("hud");
  const hudSector = document.getElementById("hud-sector");
  const hudCores = document.getElementById("hud-cores");
  const hudScore = document.getElementById("hud-score");
  const hudStatus = document.getElementById("hud-status");
  const hudLives = document.getElementById("hud-lives");
  const bestScoreBadge = document.getElementById("best-score-badge");
  const victoryTitle = document.getElementById("victory-title");
  const victoryStats = document.getElementById("victory-stats");
  const gameoverStats = document.getElementById("gameover-stats");
  const btnNextLevel = document.getElementById("btn-next-level");
  const btnMute = document.getElementById("btn-mute");

  // ===== Level Definitions =====
  const LEVELS = [
    {
      name: "Frost Ring",
      sectorLabel: "01",
      coresRequired: 8,
      baseRingSpeed: 0.22,
      hazardSpeed: 0.42,
      hazardCount: 4,
      coreSpawnCount: 5,
    },
    {
      name: "Cryo Vortex",
      sectorLabel: "02",
      coresRequired: 12,
      baseRingSpeed: 0.36,
      hazardSpeed: 0.65,
      hazardCount: 6,
      coreSpawnCount: 6,
    },
    {
      name: "Absolute Zero",
      sectorLabel: "03",
      coresRequired: 16,
      baseRingSpeed: 0.52,
      hazardSpeed: 0.88,
      hazardCount: 9,
      coreSpawnCount: 6,
    },
  ];

  // ===== Audio Helper (Procedural Web Audio, Zero External Assets) =====
  let audioCtx = null;
  let sfxEnabled = true;

  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      const AudioContextCtor = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AudioContextCtor();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
  }

  function playTone(freq, duration, type = "sine", volume = 0.08, slideTo = null) {
    if (!sfxEnabled) return;
    ensureAudio();
    if (!audioCtx) return;

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }

    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  function playClick() {
    playTone(520, 0.08, "triangle", 0.06, 760);
  }

  function playCorePickup() {
    playTone(620, 0.14, "sine", 0.09, 1080);
    setTimeout(() => playTone(920, 0.14, "triangle", 0.05, 1320), 45);
  }

  function playLaneShift() {
    playTone(300, 0.09, "sine", 0.05, 480);
  }

  function playHit() {
    playTone(170, 0.28, "sawtooth", 0.09, 58);
  }

  function playVictory() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, i) => {
      setTimeout(() => playTone(n, 0.22, "triangle", 0.08), i * 90);
    });
  }

  // ===== State =====
  let state = "menu"; // "menu" | "playing" | "paused" | "victory" | "gameover"
  let currentLevelIndex = 0;
  let score = 0;
  let bestScore = Number(localStorage.getItem("cryoCentrifugeBest") || 0);
  let coresCollected = 0;
  let lives = 3;
  let invulnTimer = 0;
  let ringRotation = 0;
  let time = 0;
  let width = 1280;
  let height = 720;
  let dpr = Math.min(window.devicePixelRatio || 1, 2);
  let centerX = 640;
  let centerY = 360;
  let ringRadii = [120, 195, 270];

  const keys = {
    left: false,
    right: false,
  };

  const player = {
    ring: 1, // 0 = inner, 1 = middle, 2 = outer
    angle: -Math.PI / 2,
    radius: 195,
    angularVel: 0,
  };

  let cores = [];
  let hazards = [];
  let particles = [];
  let snowFlakes = [];
  let gate = {
    active: false,
    ring: 2,
    angle: Math.PI / 2,
  };

  // ===== Resize & Ambient Snow =====
  function resize() {
    width = window.innerWidth;
    height = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    centerX = width / 2;
    centerY = height / 2;
    const minDim = Math.min(width, height);
    ringRadii = [
      Math.max(88, minDim * 0.17),
      Math.max(142, minDim * 0.275),
      Math.max(196, minDim * 0.38),
    ];
    player.radius = ringRadii[player.ring];
  }

  function initSnow() {
    snowFlakes = [];
    for (let i = 0; i < 85; i++) {
      snowFlakes.push({
        angle: Math.random() * Math.PI * 2,
        dist: 0.08 + Math.random() * 0.72,
        size: 1 + Math.random() * 2.4,
        speed: 0.04 + Math.random() * 0.14,
        alpha: 0.25 + Math.random() * 0.55,
        hue: Math.random() > 0.45 ? "cyan" : "purple",
      });
    }
  }

  function spawnParticles(x, y, color, count = 14, speed = 130) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 35 + Math.random() * speed;
      particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85,
        size: 2 + Math.random() * 3,
        color,
      });
    }
  }

  // ===== UI Helpers =====
  function showOverlay(name) {
    Object.values(overlays).forEach((el) => el.classList.remove("active"));
    if (name && overlays[name]) {
      overlays[name].classList.add("active");
    }
  }

  function updateHUD() {
    const level = LEVELS[currentLevelIndex];
    hudSector.textContent = level.sectorLabel;
    hudCores.textContent = `${coresCollected} / ${level.coresRequired}`;
    hudScore.textContent = String(score);
    bestScoreBadge.textContent = `Best: ${bestScore}`;

    if (gate.active) {
      hudStatus.textContent = "ENTER THE WARP GATE";
      hudStatus.classList.add("gate-open");
    } else {
      hudStatus.textContent = "COLLECT CRYO CORES";
      hudStatus.classList.remove("gate-open");
    }

    hudLives.innerHTML = "";
    for (let i = 0; i < 3; i++) {
      const pip = document.createElement("span");
      pip.className = "life-pip" + (i >= lives ? " lost" : "");
      hudLives.appendChild(pip);
    }
  }

  function saveBestScore() {
    if (score > bestScore) {
      bestScore = score;
      localStorage.setItem("cryoCentrifugeBest", String(bestScore));
    }
  }

  // ===== Level Setup =====
  function spawnCore() {
    const ring = Math.floor(Math.random() * 3);
    let angle = Math.random() * Math.PI * 2;

    // Avoid spawning right on top of the player
    for (let attempt = 0; attempt < 10; attempt++) {
      const dAngle = Math.abs(Math.atan2(Math.sin(angle - player.angle), Math.cos(angle - player.angle)));
      if (ring !== player.ring || dAngle > 0.65) break;
      angle = Math.random() * Math.PI * 2;
    }

    cores.push({
      ring,
      angle,
      pulse: Math.random() * Math.PI * 2,
      variant: Math.random() > 0.4 ? "cyan" : "purple",
    });
  }

  function startLevel(index) {
    currentLevelIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
    const level = LEVELS[currentLevelIndex];

    score = 0;
    coresCollected = 0;
    lives = 3;
    invulnTimer = 1.0;
    player.ring = 1;
    player.angle = -Math.PI / 2;
    player.radius = ringRadii[1];
    player.angularVel = 0;

    gate.active = false;
    gate.ring = 2;
    gate.angle = Math.PI / 2;

    cores = [];
    for (let i = 0; i < level.coreSpawnCount; i++) {
      spawnCore();
    }

    hazards = [];
    for (let i = 0; i < level.hazardCount; i++) {
      const ring = i % 3;
      const baseAngle = (i / level.hazardCount) * Math.PI * 2 + 0.5;
      hazards.push({
        ring,
        angle: baseAngle,
        dir: i % 2 === 0 ? 1 : -1,
        speed: level.hazardSpeed * (0.8 + (i % 3) * 0.2),
        size: 11 + (ring === 2 ? 2 : 0),
      });
    }

    particles = [];
    state = "playing";
    showOverlay(null);
    hud.classList.remove("hidden");
    updateHUD();
  }

  function goToMainMenu() {
    state = "menu";
    hud.classList.add("hidden");
    updateHUD();
    showOverlay("main");
  }

  function shiftRing(delta) {
    if (state !== "playing") return;
    const next = Math.max(0, Math.min(2, player.ring + delta));
    if (next !== player.ring) {
      player.ring = next;
      playLaneShift();
    }
  }

  function cycleRing() {
    if (state !== "playing") return;
    player.ring = (player.ring + 1) % 3;
    playLaneShift();
  }

  // ===== Input Handlers =====
  window.addEventListener("keydown", (e) => {
    const code = e.code;

    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) {
      e.preventDefault();
    }

    if (code === "ArrowLeft" || code === "KeyA") keys.left = true;
    if (code === "ArrowRight" || code === "KeyD") keys.right = true;

    if (state === "playing") {
      if (code === "ArrowUp" || code === "KeyW") shiftRing(1);
      if (code === "ArrowDown" || code === "KeyS") shiftRing(-1);
      if (code === "Space") cycleRing();
      if (code === "KeyP" || code === "Escape") {
        state = "paused";
        showOverlay("pause");
      }
    } else if (state === "paused") {
      if (code === "KeyP" || code === "Escape") {
        state = "playing";
        showOverlay(null);
      }
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "ArrowLeft" || e.code === "KeyA") keys.left = false;
    if (e.code === "ArrowRight" || e.code === "KeyD") keys.right = false;
  });

  // ===== Menu Button Bindings =====
  document.getElementById("btn-start").addEventListener("click", () => {
    playClick();
    startLevel(0);
  });

  document.getElementById("btn-levels").addEventListener("click", () => {
    playClick();
    showOverlay("levels");
  });

  document.getElementById("btn-how").addEventListener("click", () => {
    playClick();
    showOverlay("how");
  });

  document.getElementById("btn-levels-back").addEventListener("click", () => {
    playClick();
    showOverlay("main");
  });

  document.getElementById("btn-how-back").addEventListener("click", () => {
    playClick();
    showOverlay("main");
  });

  document.getElementById("btn-how-start").addEventListener("click", () => {
    playClick();
    startLevel(0);
  });

  document.querySelectorAll(".level-card").forEach((card) => {
    card.addEventListener("click", () => {
      playClick();
      const idx = Number(card.getAttribute("data-level") || 0);
      startLevel(idx);
    });
  });

  document.getElementById("btn-pause").addEventListener("click", () => {
    if (state === "playing") {
      playClick();
      state = "paused";
      showOverlay("pause");
    }
  });

  document.getElementById("btn-resume").addEventListener("click", () => {
    playClick();
    state = "playing";
    showOverlay(null);
  });

  document.getElementById("btn-restart-pause").addEventListener("click", () => {
    playClick();
    startLevel(currentLevelIndex);
  });

  document.getElementById("btn-quit-pause").addEventListener("click", () => {
    playClick();
    goToMainMenu();
  });

  btnNextLevel.addEventListener("click", () => {
    playClick();
    if (currentLevelIndex + 1 < LEVELS.length) {
      startLevel(currentLevelIndex + 1);
    } else {
      startLevel(0);
    }
  });

  document.getElementById("btn-victory-replay").addEventListener("click", () => {
    playClick();
    startLevel(currentLevelIndex);
  });

  document.getElementById("btn-victory-menu").addEventListener("click", () => {
    playClick();
    goToMainMenu();
  });

  document.getElementById("btn-retry").addEventListener("click", () => {
    playClick();
    startLevel(currentLevelIndex);
  });

  document.getElementById("btn-gameover-levels").addEventListener("click", () => {
    playClick();
    hud.classList.add("hidden");
    showOverlay("levels");
  });

  document.getElementById("btn-gameover-menu").addEventListener("click", () => {
    playClick();
    goToMainMenu();
  });

  btnMute.addEventListener("click", () => {
    sfxEnabled = !sfxEnabled;
    btnMute.textContent = sfxEnabled ? "SFX: ON" : "SFX: OFF";
    if (sfxEnabled) playClick();
  });

  // ===== Simulation Update =====
  function angleDiff(a, b) {
    return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  }

  function update(dt) {
    time += dt;
    const level = LEVELS[currentLevelIndex];
    const rotSpeed = state === "playing" ? level.baseRingSpeed : 0.14;
    ringRotation += rotSpeed * dt;

    // Update drifting ice crystals
    for (const s of snowFlakes) {
      s.angle += s.speed * dt * (state === "playing" ? 1.15 : 0.8);
    }

    // Update particles
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    if (state !== "playing") return;

    // Player angular movement
    const moveDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const maxSpeed = 2.65;
    if (moveDir !== 0) {
      player.angularVel += (moveDir * maxSpeed - player.angularVel) * Math.min(1, dt * 14);
    } else {
      player.angularVel *= Math.pow(0.05, dt);
    }
    player.angle += player.angularVel * dt;

    // Smoothly interpolate player radius to target ring
    const targetRadius = ringRadii[player.ring];
    player.radius += (targetRadius - player.radius) * Math.min(1, dt * 15);

    if (invulnTimer > 0) invulnTimer -= dt;

    const px = centerX + Math.cos(player.angle) * player.radius;
    const py = centerY + Math.sin(player.angle) * player.radius;

    // Cores update & collision
    for (let i = cores.length - 1; i >= 0; i--) {
      const c = cores[i];
      c.pulse += dt * 4;
      const cr = ringRadii[c.ring];
      const cx = centerX + Math.cos(c.angle) * cr;
      const cy = centerY + Math.sin(c.angle) * cr;

      const dist = Math.hypot(px - cx, py - cy);
      if (dist < 26) {
        cores.splice(i, 1);
        coresCollected += 1;
        score += c.variant === "purple" ? 150 : 100;
        playCorePickup();
        spawnParticles(cx, cy, c.variant === "purple" ? "#c084fc" : "#4de8ff", 16, 150);

        if (coresCollected >= level.coresRequired && !gate.active) {
          gate.active = true;
          gate.ring = (player.ring + 1) % 3;
          gate.angle = player.angle + Math.PI;
        } else if (!gate.active && cores.length < level.coreSpawnCount) {
          spawnCore();
        }
        updateHUD();
      }
    }

    // Hazards update & collision
    for (const h of hazards) {
      h.angle += h.speed * h.dir * dt;
      const hr = ringRadii[h.ring];
      const hx = centerX + Math.cos(h.angle) * hr;
      const hy = centerY + Math.sin(h.angle) * hr;

      if (invulnTimer <= 0 && Math.hypot(px - hx, py - hy) < 18 + h.size * 0.5) {
        lives -= 1;
        invulnTimer = 1.6;
        playHit();
        spawnParticles(px, py, "#ff6b6b", 22, 190);
        updateHUD();

        if (lives <= 0) {
          saveBestScore();
          gameoverStats.textContent = `Score: ${score} | Cores Collected: ${coresCollected}`;
          state = "gameover";
          showOverlay("gameover");
          return;
        }
      }
    }

    // Warp gate check
    if (gate.active) {
      const gr = ringRadii[gate.ring];
      const gx = centerX + Math.cos(gate.angle) * gr;
      const gy = centerY + Math.sin(gate.angle) * gr;
      if (Math.hypot(px - gx, py - gy) < 34 || (player.ring === gate.ring && angleDiff(player.angle, gate.angle) < 0.14)) {
        const bonus = lives * 250;
        score += bonus;
        saveBestScore();
        playVictory();
        spawnParticles(gx, gy, "#a855f7", 30, 220);

        victoryTitle.textContent =
          currentLevelIndex === LEVELS.length - 1 ? "Cryo Core Stabilized!" : `Sector ${level.sectorLabel} Cleared`;
        victoryStats.textContent = `Score: ${score} | Integrity Bonus: +${bonus}`;
        btnNextLevel.textContent =
          currentLevelIndex === LEVELS.length - 1 ? "Play Again" : "Next Sector";

        state = "victory";
        showOverlay("victory");
      }
    }
  }

  // ===== Render =====
  function drawBackground() {
    const bgGrad = ctx.createRadialGradient(
      centerX,
      centerY,
      20,
      centerX,
      centerY,
      Math.max(width, height) * 0.72
    );
    bgGrad.addColorStop(0, "#10254f");
    bgGrad.addColorStop(0.42, "#07122b");
    bgGrad.addColorStop(1, "#030610");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle energy halo behind centrifuge
    const halo = ctx.createRadialGradient(
      centerX,
      centerY,
      ringRadii[0] * 0.4,
      centerX,
      centerY,
      ringRadii[2] * 1.4
    );
    halo.addColorStop(0, "rgba(77, 232, 255, 0.14)");
    halo.addColorStop(0.55, "rgba(124, 58, 237, 0.1)");
    halo.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadii[2] * 1.4, 0, Math.PI * 2);
    ctx.fill();

    // Ambient frost crystals
    const maxR = Math.max(width, height) * 0.75;
    for (const s of snowFlakes) {
      const r = s.dist * maxR;
      const sx = centerX + Math.cos(s.angle) * r;
      const sy = centerY + Math.sin(s.angle) * r;
      ctx.fillStyle =
        s.hue === "cyan"
          ? `rgba(125, 211, 252, ${s.alpha})`
          : `rgba(192, 132, 252, ${s.alpha * 0.85})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.size, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawCentrifuge() {
    ctx.save();
    ctx.translate(centerX, centerY);

    // Rotating turbine spokes
    ctx.save();
    ctx.rotate(ringRotation);
    const spokeCount = 6;
    for (let i = 0; i < spokeCount; i++) {
      const a = (i / spokeCount) * Math.PI * 2;
      ctx.strokeStyle = i % 2 === 0 ? "rgba(77, 232, 255, 0.16)" : "rgba(168, 85, 247, 0.15)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 32, Math.sin(a) * 32);
      ctx.lineTo(Math.cos(a) * (ringRadii[2] + 34), Math.sin(a) * (ringRadii[2] + 34));
      ctx.stroke();
    }
    ctx.restore();

    // Three cryo rails
    ringRadii.forEach((r, idx) => {
      const isPlayerRing = state === "playing" && player.ring === idx;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.strokeStyle = isPlayerRing
        ? "rgba(77, 232, 255, 0.72)"
        : idx === 1
          ? "rgba(168, 85, 247, 0.38)"
          : "rgba(96, 165, 250, 0.32)";
      ctx.lineWidth = isPlayerRing ? 3.5 : 2;
      ctx.shadowColor = isPlayerRing ? "#4de8ff" : "#7c3aed";
      ctx.shadowBlur = isPlayerRing ? 18 : 8;
      ctx.stroke();

      // Segmented rotating frost arc
      ctx.save();
      ctx.rotate(ringRotation * (idx % 2 === 0 ? 1.4 : -1.2));
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 0.42);
      ctx.strokeStyle = idx === 1 ? "rgba(216, 180, 254, 0.55)" : "rgba(125, 211, 252, 0.55)";
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    });

    // Central cryo core reactor
    const corePulse = 1 + Math.sin(time * 3.2) * 0.08;
    const coreGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 38 * corePulse);
    coreGrad.addColorStop(0, "#ffffff");
    coreGrad.addColorStop(0.38, "#67e8f9");
    coreGrad.addColorStop(0.75, "rgba(124, 58, 237, 0.7)");
    coreGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.shadowColor = "#4de8ff";
    ctx.shadowBlur = 26;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 38 * corePulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.shadowBlur = 0;
  }

  function drawEntities() {
    // Draw Cryo Cores
    for (const c of cores) {
      const r = ringRadii[c.ring];
      const x = centerX + Math.cos(c.angle) * r;
      const y = centerY + Math.sin(c.angle) * r;
      const scale = 1 + Math.sin(c.pulse) * 0.16;

      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = c.variant === "purple" ? "#c084fc" : "#4de8ff";
      ctx.shadowBlur = 16;
      ctx.fillStyle = c.variant === "purple" ? "#d8b4fe" : "#99f3ff";
      ctx.beginPath();
      ctx.arc(0, 0, 9 * scale, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(0, 0, 4 * scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw Warp Gate when active
    if (gate.active) {
      const r = ringRadii[gate.ring];
      const x = centerX + Math.cos(gate.angle) * r;
      const y = centerY + Math.sin(gate.angle) * r;
      const pulse = 1 + Math.sin(time * 7) * 0.15;

      ctx.save();
      ctx.translate(x, y);
      ctx.shadowColor = "#a855f7";
      ctx.shadowBlur = 28;
      ctx.strokeStyle = "#e9d5ff";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 22 * pulse, 0, Math.PI * 2);
      ctx.stroke();

      const gGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, 18 * pulse);
      gGrad.addColorStop(0, "#ffffff");
      gGrad.addColorStop(0.5, "#38bdf8");
      gGrad.addColorStop(1, "rgba(168, 85, 247, 0.2)");
      ctx.fillStyle = gGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 18 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Draw Thermal Hazards
    for (const h of hazards) {
      const r = ringRadii[h.ring];
      const x = centerX + Math.cos(h.angle) * r;
      const y = centerY + Math.sin(h.angle) * r;

      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(time * 3 * h.dir);
      ctx.shadowColor = "#ff4d4d";
      ctx.shadowBlur = 14;
      ctx.fillStyle = "#ff5e5e";
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        ctx.lineTo(Math.cos(a) * h.size, Math.sin(a) * h.size);
        ctx.lineTo(Math.cos(a + Math.PI / 4) * (h.size * 0.55), Math.sin(a + Math.PI / 4) * (h.size * 0.55));
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Draw Player (only when playing or paused)
    if (state === "playing" || state === "paused" || state === "victory") {
      const blink = invulnTimer > 0 && Math.floor(time * 14) % 2 === 0;
      if (!blink) {
        const px = centerX + Math.cos(player.angle) * player.radius;
        const py = centerY + Math.sin(player.angle) * player.radius;
        const heading = player.angle + (player.angularVel >= 0 ? Math.PI / 2 : -Math.PI / 2);

        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(heading);
        ctx.shadowColor = "#4de8ff";
        ctx.shadowBlur = 20;

        // Thruster glow
        ctx.fillStyle = "#a855f7";
        ctx.beginPath();
        ctx.arc(-10, 0, 5, 0, Math.PI * 2);
        ctx.fill();

        // Craft body
        ctx.fillStyle = "#eafcff";
        ctx.strokeStyle = "#4de8ff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(15, 0);
        ctx.lineTo(-10, -10);
        ctx.lineTo(-5, 0);
        ctx.lineTo(-10, 10);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Particles
    for (const p of particles) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * alpha, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ===== Main Loop =====
  let lastTime = performance.now();

  function frame(now) {
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    update(dt);
    drawBackground();
    drawCentrifuge();
    drawEntities();

    requestAnimationFrame(frame);
  }

  // ===== Init =====
  window.addEventListener("resize", resize);
  resize();
  initSnow();
  updateHUD();
  requestAnimationFrame(frame);
})();
