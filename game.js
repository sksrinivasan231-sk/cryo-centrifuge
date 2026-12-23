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
      type: "vault",
      coresRequired: 4,
      baseRingSpeed: 0.28,
      hazardSpeed: 0.42,
      hazardCount: 0,
      coreSpawnCount: 0,
    },
    {
      name: "Cryo Vortex",
      sectorLabel: "02",
      type: "orbit",
      coresRequired: 12,
      baseRingSpeed: 0.36,
      hazardSpeed: 0.65,
      hazardCount: 6,
      coreSpawnCount: 6,
    },
    {
      name: "Absolute Zero",
      sectorLabel: "03",
      type: "orbit",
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

  function playBumperHit() {
    playTone(360, 0.12, "triangle", 0.08, 640);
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
    up: false,
    down: false,
  };

  // Orbit mode player (Sectors 2 & 3)
  const player = {
    ring: 1,
    angle: -Math.PI / 2,
    radius: 195,
    angularVel: 0,
  };

  // Vault mode entities (Level 1)
  const vault = {
    x: 0,
    y: 0,
    w: 920,
    h: 520,
    bevel: 62,
    cx: 640,
    cy: 360,
    oreStart: { x: 0, y: 0, r: 28 },
    bumpers: [],
    collectors: [],
    icicles: [],
  };

  const ore = {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    r: 14,
    trail: [],
  };

  let cores = [];
  let hazards = [];
  let particles = [];
  let ripples = [];
  let snowFlakes = [];
  let gate = {
    active: false,
    ring: 2,
    angle: Math.PI / 2,
  };

  // ===== Layout & Vault Geometry =====
  function buildVaultLayout() {
    const padX = Math.max(26, width * 0.05);
    const padTop = Math.max(76, height * 0.11);
    const padBottom = Math.max(28, height * 0.05);

    const availW = Math.max(360, width - padX * 2);
    const availH = Math.max(300, height - padTop - padBottom);

    vault.w = Math.min(1040, availW);
    vault.h = Math.min(600, availH);
    vault.x = (width - vault.w) / 2;
    vault.y = padTop + (availH - vault.h) / 2;
    vault.cx = vault.x + vault.w / 2;
    vault.cy = vault.y + vault.h / 2;
    vault.bevel = Math.min(vault.w, vault.h) * 0.11;

    // Ore Starting Position (left bay inside the vault)
    vault.oreStart = {
      x: vault.x + vault.w * 0.14,
      y: vault.cy,
      r: Math.max(24, Math.min(34, vault.h * 0.062)),
    };

    // Collector Targets (4 clearly visible targets around the vault)
    vault.collectors = [
      {
        id: 0,
        label: "C-1",
        x: vault.x + vault.w * 0.86,
        y: vault.y + vault.h * 0.25,
        r: Math.max(22, Math.min(30, vault.h * 0.052)),
        collected: false,
        flash: 0,
        color: "#4de8ff",
      },
      {
        id: 1,
        label: "C-2",
        x: vault.x + vault.w * 0.86,
        y: vault.y + vault.h * 0.75,
        r: Math.max(22, Math.min(30, vault.h * 0.052)),
        collected: false,
        flash: 0,
        color: "#c084fc",
      },
      {
        id: 2,
        label: "C-3",
        x: vault.x + vault.w * 0.5,
        y: vault.y + vault.h * 0.16,
        r: Math.max(22, Math.min(30, vault.h * 0.052)),
        collected: false,
        flash: 0,
        color: "#38bdf8",
      },
      {
        id: 3,
        label: "C-4",
        x: vault.x + vault.w * 0.5,
        y: vault.y + vault.h * 0.84,
        r: Math.max(22, Math.min(30, vault.h * 0.052)),
        collected: false,
        flash: 0,
        color: "#a855f7",
      },
    ];

    // Angled Bumper Walls (glowing diagonal deflector plates)
    const bx = vault.w * 0.22;
    const by = vault.h * 0.27;
    const segLen = Math.max(46, Math.min(82, Math.min(vault.w, vault.h) * 0.15));
    const half = segLen / 2;

    vault.bumpers = [
      // Top-left angled bumper
      {
        x1: vault.cx - bx - half * 0.72,
        y1: vault.cy - by + half * 0.72,
        x2: vault.cx - bx + half * 0.72,
        y2: vault.cy - by - half * 0.72,
        flash: 0,
        color: "#4de8ff",
      },
      // Bottom-left angled bumper
      {
        x1: vault.cx - bx - half * 0.72,
        y1: vault.cy + by - half * 0.72,
        x2: vault.cx - bx + half * 0.72,
        y2: vault.cy + by + half * 0.72,
        flash: 0,
        color: "#a855f7",
      },
      // Top-right angled bumper
      {
        x1: vault.cx + bx - half * 0.72,
        y1: vault.cy - by - half * 0.72,
        x2: vault.cx + bx + half * 0.72,
        y2: vault.cy - by + half * 0.72,
        flash: 0,
        color: "#a855f7",
      },
      // Bottom-right angled bumper
      {
        x1: vault.cx + bx - half * 0.72,
        y1: vault.cy + by + half * 0.72,
        x2: vault.cx + bx + half * 0.72,
        y2: vault.cy + by - half * 0.72,
        flash: 0,
        color: "#4de8ff",
      },
    ];

    // Procedural icicles along the top wall of the vault
    vault.icicles = [];
    const icicleCount = Math.floor((vault.w - vault.bevel * 2) / 34);
    for (let i = 0; i <= icicleCount; i++) {
      const t = i / Math.max(1, icicleCount);
      vault.icicles.push({
        x: vault.x + vault.bevel + t * (vault.w - vault.bevel * 2),
        len: 10 + ((i * 19) % 20),
        w: 6 + ((i * 7) % 6),
      });
    }

    // Keep ore inside bounds if resized during play
    if (ore.x === 0 && ore.y === 0) {
      ore.x = vault.oreStart.x;
      ore.y = vault.oreStart.y;
    } else {
      ore.x = Math.max(vault.x + 28, Math.min(vault.x + vault.w - 28, ore.x));
      ore.y = Math.max(vault.y + 28, Math.min(vault.y + vault.h - 28, ore.y));
    }
  }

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

    buildVaultLayout();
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

  function spawnRipple(x, y, color, maxR = 64) {
    ripples.push({
      x,
      y,
      r: 8,
      maxR,
      life: 0.48,
      maxLife: 0.48,
      color,
    });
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

    if (level.type === "vault") {
      hudStatus.textContent =
        coresCollected >= level.coresRequired ? "VAULT STABILIZED" : "ACTIVATE COLLECTOR TARGETS";
      hudStatus.classList.toggle("gate-open", coresCollected >= level.coresRequired);
    } else if (gate.active) {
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
    particles = [];
    ripples = [];

    if (level.type === "vault") {
      buildVaultLayout();
      ore.x = vault.oreStart.x;
      ore.y = vault.oreStart.y;
      ore.vx = 0;
      ore.vy = 0;
      ore.trail = [];
      vault.collectors.forEach((c) => {
        c.collected = false;
        c.flash = 0;
      });
      vault.bumpers.forEach((b) => {
        b.flash = 0;
      });
    } else {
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
    }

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
    if (LEVELS[currentLevelIndex].type === "vault") return;
    const next = Math.max(0, Math.min(2, player.ring + delta));
    if (next !== player.ring) {
      player.ring = next;
      playLaneShift();
    }
  }

  function cycleRing() {
    if (state !== "playing") return;
    if (LEVELS[currentLevelIndex].type === "vault") return;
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
    if (code === "ArrowUp" || code === "KeyW") keys.up = true;
    if (code === "ArrowDown" || code === "KeyS") keys.down = true;

    if (state === "playing") {
      if (LEVELS[currentLevelIndex].type === "orbit") {
        if (code === "ArrowUp" || code === "KeyW") shiftRing(1);
        if (code === "ArrowDown" || code === "KeyS") shiftRing(-1);
        if (code === "Space") cycleRing();
      } else if (code === "Space") {
        // Gentle cryo boost impulse in Level 1 vault
        const spd = Math.hypot(ore.vx, ore.vy);
        if (spd > 15) {
          ore.vx *= 1.38;
          ore.vy *= 1.38;
          spawnRipple(ore.x, ore.y, "#4de8ff", 44);
          playLaneShift();
        }
      }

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
    if (e.code === "ArrowUp" || e.code === "KeyW") keys.up = false;
    if (e.code === "ArrowDown" || e.code === "KeyS") keys.down = false;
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

  // ===== Math Helpers =====
  function angleDiff(a, b) {
    return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  }

  function resolveSegmentCollision(circle, seg) {
    const dx = seg.x2 - seg.x1;
    const dy = seg.y2 - seg.y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return false;

    const t = Math.max(0, Math.min(1, ((circle.x - seg.x1) * dx + (circle.y - seg.y1) * dy) / lenSq));
    const closestX = seg.x1 + t * dx;
    const closestY = seg.y1 + t * dy;
    const distX = circle.x - closestX;
    const distY = circle.y - closestY;
    const dist = Math.hypot(distX, distY);
    const minDist = circle.r + 7;

    if (dist < minDist && dist > 0.0001) {
      const nx = distX / dist;
      const ny = distY / dist;
      const overlap = minDist - dist;
      circle.x += nx * overlap;
      circle.y += ny * overlap;

      const dot = circle.vx * nx + circle.vy * ny;
      if (dot < 0) {
        const bounce = 1.12;
        circle.vx = (circle.vx - 2 * dot * nx) * bounce;
        circle.vy = (circle.vy - 2 * dot * ny) * bounce;
        seg.flash = 1.0;
        playBumperHit();
        spawnParticles(closestX, closestY, seg.color, 12, 135);
        spawnRipple(closestX, closestY, seg.color, 52);
        return true;
      }
    }
    return false;
  }

  // ===== Simulation Update =====
  function updateVault(dt) {
    const accel = 760;
    const ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const iy = (keys.down ? 1 : 0) - (keys.up ? 1 : 0);

    if (ix !== 0 || iy !== 0) {
      const mag = Math.hypot(ix, iy);
      ore.vx += (ix / mag) * accel * dt;
      ore.vy += (iy / mag) * accel * dt;
    }

    // Gentle swirl force from the glowing central centrifuge
    const dxC = ore.x - vault.cx;
    const dyC = ore.y - vault.cy;
    const distC = Math.hypot(dxC, dyC);
    const maxSwirlR = Math.min(vault.w, vault.h) * 0.34;
    if (distC > 38 && distC < maxSwirlR) {
      const strength = 95 * (1 - distC / maxSwirlR);
      ore.vx += (-dyC / distC) * strength * dt;
      ore.vy += (dxC / distC) * strength * dt;
    }

    // Damping & max speed clamp
    const drag = Math.pow(0.28, dt);
    ore.vx *= drag;
    ore.vy *= drag;
    const spd = Math.hypot(ore.vx, ore.vy);
    const maxSpd = 420;
    if (spd > maxSpd) {
      ore.vx = (ore.vx / spd) * maxSpd;
      ore.vy = (ore.vy / spd) * maxSpd;
    }

    ore.x += ore.vx * dt;
    ore.y += ore.vy * dt;

    // Trail update
    ore.trail.unshift({ x: ore.x, y: ore.y });
    if (ore.trail.length > 14) ore.trail.pop();

    // Outer ice-covered vault wall collisions
    const pad = ore.r + 10;
    const left = vault.x + pad;
    const right = vault.x + vault.w - pad;
    const top = vault.y + pad;
    const bottom = vault.y + vault.h - pad;

    if (ore.x < left) {
      ore.x = left;
      ore.vx = Math.abs(ore.vx) * 0.85;
      spawnParticles(vault.x + 8, ore.y, "#99f3ff", 6, 80);
    } else if (ore.x > right) {
      ore.x = right;
      ore.vx = -Math.abs(ore.vx) * 0.85;
      spawnParticles(vault.x + vault.w - 8, ore.y, "#99f3ff", 6, 80);
    }
    if (ore.y < top) {
      ore.y = top;
      ore.vy = Math.abs(ore.vy) * 0.85;
      spawnParticles(ore.x, vault.y + 8, "#99f3ff", 6, 80);
    } else if (ore.y > bottom) {
      ore.y = bottom;
      ore.vy = -Math.abs(ore.vy) * 0.85;
      spawnParticles(ore.x, vault.y + vault.h - 8, "#99f3ff", 6, 80);
    }

    // Angled bumper wall collisions
    for (const b of vault.bumpers) {
      if (b.flash > 0) b.flash = Math.max(0, b.flash - dt * 3.2);
      resolveSegmentCollision(ore, b);
    }

    // Collector target collisions
    for (const c of vault.collectors) {
      if (c.flash > 0) c.flash = Math.max(0, c.flash - dt * 2.5);
      if (!c.collected && Math.hypot(ore.x - c.x, ore.y - c.y) < c.r + ore.r) {
        c.collected = true;
        c.flash = 1.0;
        coresCollected += 1;
        score += 200;
        playCorePickup();
        spawnParticles(c.x, c.y, c.color, 22, 175);
        spawnRipple(c.x, c.y, c.color, 76);
        updateHUD();

        if (coresCollected >= LEVELS[currentLevelIndex].coresRequired) {
          const bonus = lives * 250;
          score += bonus;
          saveBestScore();
          playVictory();
          victoryTitle.textContent = "Sector 01 Cleared";
          victoryStats.textContent = `Score: ${score} | Integrity Bonus: +${bonus}`;
          btnNextLevel.textContent = "Next Sector";
          state = "victory";
          showOverlay("victory");
        }
      }
    }
  }

  function updateOrbit(dt) {
    const level = LEVELS[currentLevelIndex];

    const moveDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    const maxSpeed = 2.65;
    if (moveDir !== 0) {
      player.angularVel += (moveDir * maxSpeed - player.angularVel) * Math.min(1, dt * 14);
    } else {
      player.angularVel *= Math.pow(0.05, dt);
    }
    player.angle += player.angularVel * dt;

    const targetRadius = ringRadii[player.ring];
    player.radius += (targetRadius - player.radius) * Math.min(1, dt * 15);

    if (invulnTimer > 0) invulnTimer -= dt;

    const px = centerX + Math.cos(player.angle) * player.radius;
    const py = centerY + Math.sin(player.angle) * player.radius;

    for (let i = cores.length - 1; i >= 0; i--) {
      const c = cores[i];
      c.pulse += dt * 4;
      const cr = ringRadii[c.ring];
      const cx = centerX + Math.cos(c.angle) * cr;
      const cy = centerY + Math.sin(c.angle) * cr;

      if (Math.hypot(px - cx, py - cy) < 26) {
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

  function update(dt) {
    time += dt;
    const level = LEVELS[currentLevelIndex];
    const rotSpeed = state === "playing" ? level.baseRingSpeed : 0.18;
    ringRotation += rotSpeed * dt;

    for (const s of snowFlakes) {
      s.angle += s.speed * dt * (state === "playing" ? 1.15 : 0.8);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    for (let i = ripples.length - 1; i >= 0; i--) {
      const rp = ripples[i];
      rp.life -= dt;
      const progress = 1 - rp.life / rp.maxLife;
      rp.r = 8 + (rp.maxR - 8) * progress;
      if (rp.life <= 0) ripples.splice(i, 1);
    }

    if (state !== "playing") return;

    if (level.type === "vault") {
      updateVault(dt);
    } else {
      updateOrbit(dt);
    }
  }

  // ===== Render Helpers =====
  function traceVaultPath(inset = 0) {
    const x = vault.x + inset;
    const y = vault.y + inset;
    const w = vault.w - inset * 2;
    const h = vault.h - inset * 2;
    const b = Math.max(12, vault.bevel - inset * 0.5);

    ctx.beginPath();
    ctx.moveTo(x + b, y);
    ctx.lineTo(x + w - b, y);
    ctx.lineTo(x + w, y + b);
    ctx.lineTo(x + w, y + h - b);
    ctx.lineTo(x + w - b, y + h);
    ctx.lineTo(x + b, y + h);
    ctx.lineTo(x, y + h - b);
    ctx.lineTo(x, y + b);
    ctx.closePath();
  }

  function drawBackground() {
    const bgGrad = ctx.createRadialGradient(
      centerX,
      centerY,
      20,
      centerX,
      centerY,
      Math.max(width, height) * 0.75
    );
    bgGrad.addColorStop(0, "#10254f");
    bgGrad.addColorStop(0.45, "#07122b");
    bgGrad.addColorStop(1, "#030610");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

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

  function drawMechanicalRing(radius, teeth, speed, color, lineWidth = 2.5) {
    ctx.save();
    ctx.rotate(ringRotation * speed);

    // Main rail
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Mechanical teeth / notches
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const rIn = radius - 6;
      const rOut = radius + 6;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      ctx.lineTo(Math.cos(a) * rOut, Math.sin(a) * rOut);
      ctx.strokeStyle = i % 2 === 0 ? "rgba(186, 230, 253, 0.5)" : "rgba(192, 132, 252, 0.45)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // Glowing arc segment
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 0.45);
    ctx.strokeStyle = "rgba(125, 211, 252, 0.82)";
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.restore();
  }

  function drawVaultScene() {
    ctx.save();

    // Vault chamber floor with radial cryo glow
    traceVaultPath(0);
    const floorGrad = ctx.createRadialGradient(
      vault.cx,
      vault.cy,
      20,
      vault.cx,
      vault.cy,
      Math.max(vault.w, vault.h) * 0.62
    );
    floorGrad.addColorStop(0, "#122b5e");
    floorGrad.addColorStop(0.5, "#091836");
    floorGrad.addColorStop(1, "#050c1f");
    ctx.fillStyle = floorGrad;
    ctx.fill();

    // Clip to vault floor for subtle frost grid and sheen
    ctx.save();
    traceVaultPath(4);
    ctx.clip();

    // Subtle hexagonal/square cryo deck grid
    ctx.strokeStyle = "rgba(77, 232, 255, 0.08)";
    ctx.lineWidth = 1;
    const step = 44;
    for (let gx = vault.x; gx <= vault.x + vault.w; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx, vault.y);
      ctx.lineTo(gx, vault.y + vault.h);
      ctx.stroke();
    }
    for (let gy = vault.y; gy <= vault.y + vault.h; gy += step) {
      ctx.beginPath();
      ctx.moveTo(vault.x, gy);
      ctx.lineTo(vault.x + vault.w, gy);
      ctx.stroke();
    }

    // Animated ice sheen sweep across vault floor
    const sweepX = vault.x + ((time * 110) % (vault.w + 260)) - 130;
    const sheen = ctx.createLinearGradient(sweepX - 80, vault.y, sweepX + 80, vault.y + vault.h);
    sheen.addColorStop(0, "rgba(125, 211, 252, 0)");
    sheen.addColorStop(0.5, "rgba(125, 211, 252, 0.07)");
    sheen.addColorStop(1, "rgba(168, 85, 247, 0)");
    ctx.fillStyle = sheen;
    ctx.fillRect(vault.x, vault.y, vault.w, vault.h);

    // Hanging icicles along the top wall
    for (const ic of vault.icicles) {
      const shimmer = 0.72 + Math.sin(time * 2.5 + ic.x * 0.03) * 0.16;
      const ig = ctx.createLinearGradient(ic.x, vault.y, ic.x, vault.y + ic.len);
      ig.addColorStop(0, `rgba(224, 247, 255, ${shimmer})`);
      ig.addColorStop(0.65, `rgba(77, 232, 255, ${shimmer * 0.65})`);
      ig.addColorStop(1, "rgba(168, 85, 247, 0.08)");
      ctx.fillStyle = ig;
      ctx.beginPath();
      ctx.moveTo(ic.x - ic.w / 2, vault.y + 4);
      ctx.lineTo(ic.x + ic.w / 2, vault.y + 4);
      ctx.lineTo(ic.x, vault.y + 4 + ic.len);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // Ice-covered vault wall outer border
    traceVaultPath(0);
    ctx.strokeStyle = "#4de8ff";
    ctx.lineWidth = 4;
    ctx.shadowColor = "#38bdf8";
    ctx.shadowBlur = 18;
    ctx.stroke();

    // Inner purple frost trim
    traceVaultPath(9);
    ctx.strokeStyle = "rgba(192, 132, 252, 0.58)";
    ctx.lineWidth = 2;
    ctx.shadowColor = "#a855f7";
    ctx.shadowBlur = 10;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Energy conduit beams from centrifuge to collector targets
    for (const c of vault.collectors) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([8, 8]);
      ctx.lineDashOffset = -time * (c.collected ? 70 : 30);
      ctx.moveTo(vault.cx, vault.cy);
      ctx.lineTo(c.x, c.y);
      ctx.strokeStyle = c.collected ? c.color : "rgba(125, 211, 252, 0.22)";
      ctx.lineWidth = c.collected ? 2.5 : 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // Central Glowing Centrifuge & Mechanical Rings
    ctx.save();
    ctx.translate(vault.cx, vault.cy);
    const baseR = Math.min(vault.w, vault.h) * 0.26;
    drawMechanicalRing(baseR * 1.18, 24, 0.65, "rgba(77, 232, 255, 0.42)", 2.5);
    drawMechanicalRing(baseR * 0.88, 18, -0.95, "rgba(168, 85, 247, 0.58)", 3);
    drawMechanicalRing(baseR * 0.58, 12, 1.35, "rgba(125, 211, 252, 0.68)", 2.5);

    // Reactor core glow
    const corePulse = 1 + Math.sin(time * 3.8) * 0.1;
    const coreGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, baseR * 0.4 * corePulse);
    coreGrad.addColorStop(0, "#ffffff");
    coreGrad.addColorStop(0.35, "#67e8f9");
    coreGrad.addColorStop(0.72, "rgba(147, 51, 234, 0.78)");
    coreGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.shadowColor = "#4de8ff";
    ctx.shadowBlur = 28;
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, baseR * 0.4 * corePulse, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.shadowBlur = 0;

    // Angled Bumper Walls
    for (const b of vault.bumpers) {
      ctx.save();
      const glow = 10 + b.flash * 22;
      ctx.shadowColor = b.flash > 0 ? "#ffffff" : b.color;
      ctx.shadowBlur = glow;
      ctx.lineCap = "round";
      ctx.strokeStyle = b.flash > 0.2 ? "#ffffff" : b.color;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();

      ctx.strokeStyle = "#e6f9ff";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(b.x1, b.y1);
      ctx.lineTo(b.x2, b.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Ore Starting Position
    const os = vault.oreStart;
    const startPulse = 1 + Math.sin(time * 4) * 0.1;
    ctx.save();
    ctx.translate(os.x, os.y);
    ctx.shadowColor = "#4de8ff";
    ctx.shadowBlur = 16;
    ctx.strokeStyle = "rgba(77, 232, 255, 0.85)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(0, 0, os.r * startPulse, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(192, 132, 252, 0.6)";
    ctx.setLineDash([5, 5]);
    ctx.rotate(-time * 1.2);
    ctx.beginPath();
    ctx.arc(0, 0, os.r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    ctx.font = "700 11px 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillStyle = "#99f3ff";
    ctx.fillText("ORE START", os.x, os.y + os.r + 18);

    // Collector Targets
    for (const c of vault.collectors) {
      const pulse = 1 + Math.sin(time * 4.5 + c.id) * 0.09;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.shadowColor = c.color;
      ctx.shadowBlur = c.collected ? 24 : 14;

      // Outer bracket ring
      ctx.strokeStyle = c.collected ? "#5ef2b6" : c.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, c.r * pulse, 0, Math.PI * 2);
      ctx.stroke();

      // Inner target core
      ctx.fillStyle = c.collected ? "rgba(94, 242, 182, 0.78)" : "rgba(10, 26, 58, 0.85)";
      ctx.beginPath();
      ctx.arc(0, 0, c.r * 0.62, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.font = "800 11px 'Segoe UI', system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.collected ? "OK" : c.label, 0, 1);
      ctx.restore();
    }

    // Ore Entity & Trail (only while playing/paused/victory in Level 1)
    if (state === "playing" || state === "paused" || state === "victory") {
      for (let i = 0; i < ore.trail.length; i++) {
        const pt = ore.trail[i];
        const alpha = (1 - i / ore.trail.length) * 0.38;
        const size = ore.r * (1 - i / ore.trail.length) * 0.85;
        ctx.fillStyle = `rgba(77, 232, 255, ${alpha})`;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, size, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.translate(ore.x, ore.y);
      ctx.rotate(time * 2.4);
      ctx.shadowColor = "#4de8ff";
      ctx.shadowBlur = 22;

      // Crystalline ore diamond
      ctx.fillStyle = "#a5f3fc";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -ore.r);
      ctx.lineTo(ore.r * 0.88, 0);
      ctx.lineTo(0, ore.r);
      ctx.lineTo(-ore.r * 0.88, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#c084fc";
      ctx.beginPath();
      ctx.arc(0, 0, ore.r * 0.36, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  function drawCentrifugeOrbit() {
    ctx.save();
    ctx.translate(centerX, centerY);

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

    ringRadii.forEach((r, idx) => {
      const isPlayerRing = state === "playing" && player.ring === idx;
      drawMechanicalRing(
        r,
        18 + idx * 6,
        idx % 2 === 0 ? 1.1 : -1.0,
        isPlayerRing ? "rgba(77, 232, 255, 0.78)" : "rgba(168, 85, 247, 0.38)",
        isPlayerRing ? 3.5 : 2
      );
    });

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

    // Cores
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

    // Warp Gate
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

    // Hazards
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

    // Player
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

        ctx.fillStyle = "#a855f7";
        ctx.beginPath();
        ctx.arc(-10, 0, 5, 0, Math.PI * 2);
        ctx.fill();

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
  }

  function drawEffects() {
    for (const rp of ripples) {
      const alpha = Math.max(0, rp.life / rp.maxLife);
      ctx.save();
      ctx.strokeStyle = rp.color;
      ctx.globalAlpha = alpha * 0.8;
      ctx.lineWidth = 3 * alpha;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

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

    if (state === "menu" || LEVELS[currentLevelIndex].type === "vault") {
      drawVaultScene();
    } else {
      drawCentrifugeOrbit();
    }

    drawEffects();
    requestAnimationFrame(frame);
  }

  // ===== Init =====
  window.addEventListener("resize", resize);
  resize();
  initSnow();
  updateHUD();
  requestAnimationFrame(frame);
})();
