export const WHO_USES_CLOUD_PC_LIST = [
  {
    icon: "🏗️",
    title: "BIM, Structural & Industrial 3D Teams",
    desc: "Engineering firms, BIM coordinators, MEP modelers, and plant/steel detailing studios working on large assemblies and 3D models."
  },
  {
    icon: "🏛️",
    title: "Architecture, Interior Design & Visualization Studios",
    desc: "Designers running real-time architectural renders, walkthroughs, and scene lighting for client presentations."
  },
  {
    icon: "🎮",
    title: "Gaming Cafes & Esports Lounges",
    desc: "Cafe owners expanding capacity during peak hours or weekends without buying extra GPU rigs upfront, using Cloud PCs for high-FPS 3D gaming."
  },
  {
    icon: "🎬",
    title: "Video Editors, VFX & Motion Designers",
    desc: "Creators editing 4K/6K timelines, color grading, compositing, or motion graphics on lighter local laptops."
  },
  {
    icon: "⚙️",
    title: "Product & Mechanical Engineering Teams",
    desc: "Teams running 3D CAD modeling, assemblies, and simulation where fast single-core clocks and high RAM matter."
  },
  {
    icon: "🌐",
    title: "Distributed / Hybrid Teams & Offshore Contractors",
    desc: "Studios onboarding temporary contractors or distributed staff who need instant access to a high-spec environment over Headscale without shipping hardware."
  },
  {
    icon: "🎓",
    title: "Training Institutes & Skill Bootcamps",
    desc: "Coaching centers running short-term cohorts in 3D modeling, rendering, or AI workflows where students use their own devices."
  }
];

export const SOFTWARE_3D_AI_LIST = [
  "BIM (Autodesk Revit / Navisworks)",
  "Tekla Structures",
  "SDS/2",
  "AVEVA E3D",
  "Hexagon Smart 3D / SP3D",
  "SolidWorks",
  "AutoCAD",
  "Autodesk 3ds Max",
  "Blender",
  "Rhino 3D & Grasshopper",
  "ArchiCAD",
  "Lumion",
  "Twinmotion",
  "Enscape",
  "D5 Render",
  "V-Ray",
  "Cinema 4D",
  "Houdini",
  "DaVinci Resolve / After Effects / Premiere Pro",
  "PyTorch / TensorFlow / ComfyUI / Ollama (AI Workflows)"
];

export const GAMES_3D_LIST = [
  "EA Sports FC",
  "EA Sports WRC",
  "EA Sports Madden NFL",
  "EA Sports F1",
  "Cyberpunk 2077",
  "Black Myth: Wukong",
  "Red Dead Redemption 2",
  "Forza Horizon 5",
  "Counter-Strike 2",
  "Grand Theft Auto V",
  "Alan Wake 2",
  "Baldur's Gate 3",
  "Call of Duty: Warzone",
  "Apex Legends",
  "Valorant",
  "God of War Ragnarök",
  "Hogwarts Legacy"
];

export const FAQ_ITEMS = [
  {
    q: "Why is there a 5-user minimum per subscription?",
    a: "Our Cloud PC plans are sized for teams, studios, institutes, and gaming cafes starting at a minimum of 5 users/PCs per plan so dedicated compute and Headscale access stay cost-effective. The PC count selector defaults to 0 until you enter 5 or more users and click Update."
  },
  {
    q: "How does BYOL (Bring Your Own License) work for software and games?",
    a: "You provide and manage your own valid licenses or accounts for 3D CAD/BIM software, rendering tools, AI workflows, video/VFX editors, and 3D games. Lattice Cloud PC supplies the Cloud PC hardware, DDR5 RAM, GPU compute, and Headscale connectivity."
  },
  {
    q: "How do I connect to my Cloud PC over Headscale?",
    a: "Once provisioned, you join your assigned Headscale network and use your Cloud PC IP, port (revealed when you click Show Port), and session credentials to connect with low latency and high connectivity."
  },
  {
    q: "Can I run AI workflows and heavy 3D rendering on these Cloud PCs?",
    a: "Yes. Cloud PCs are configured with high-clock processors, high-speed DDR5 RAM, and capable graphics cards suited for large 3D models, rendering engines, and AI workloads such as ComfyUI, Ollama, PyTorch, or TensorFlow (BYOL)."
  },
  {
    q: "Are these Cloud PCs suitable for 4K/6K video editing and gaming cafes?",
    a: "Yes. High-speed DDR5 memory, strong graphics cards, low latency, and high connectivity support 4K/6K timelines, color grading, compositing, and high-FPS 3D gaming (including EA Sports and AAA titles) for studios and gaming cafes."
  }
];

export const TERMS_AND_CONDITIONS = [
  {
    title: "1. Cloud PC & Headscale Connectivity",
    body: "All workstations are provisioned as Cloud PCs accessible over Headscale networking. Subscriptions require a minimum of 5 users/PCs per plan and are engineered for low latency, low downtime, and high connectivity."
  },
  {
    title: "2. Heavy 3D, AI, Video & Gaming Workloads (Productivity & Cafes)",
    body: "Cloud PCs are built with high-clock processors, high-speed DDR5 RAM, and capable graphics cards to handle large 3D models for productivity, AI-related workflows, 4K/6K VFX timelines, and GPU-intensive 3D games for studios, institutes, and gaming cafes or venues."
  },
  {
    title: "3. Bring Your Own License (BYOL — User Responsibility)",
    body: "All commercial CAD, BIM, 3D rendering, video/VFX, AI software, and 3D games must be supplied and licensed by the user or organization (BYOL). Lattice Cloud PC provides the Cloud PC compute environment and Headscale access only; users are solely responsible for valid software and game licenses."
  },
  {
    title: "4. Billing, Minimum Seats, Promocodes & Trials",
    body: "A minimum of 5 PCs/users applies to subscription updates and quotes. Trials (such as the 2-hour trial for registered accounts), promocodes, referral day bonuses, and partial payment schedules apply strictly according to active plan terms and admin confirmation."
  },
  {
    title: "5. Maintenance, Reboots & Data Responsibility",
    body: "While we target low downtime and high graphics/network performance, scheduled maintenance or emergency reboots may occur. Users should maintain local or external backups of active project files, models, and game saves."
  }
];

function escapeText(str) {
  return String(str || "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[m]));
}

export function renderFaqSection() {
  const faqContainer = document.getElementById("faq-accordion-list");
  if (!faqContainer) return;

  faqContainer.innerHTML = FAQ_ITEMS
    .map(
      (item, idx) => `
      <details class="guide-dropdown" ${idx === 0 ? "open" : ""}>
        <summary>
          <span>❓ ${escapeText(item.q)}</span>
          <span>▼</span>
        </summary>
        <p style="margin-top:8px; font-size:0.83rem; color:#cbd5e1; line-height:1.55;">
          ${escapeText(item.a)}
        </p>
      </details>`
    )
    .join("");
}

export function renderCatalogAndTerms() {
  const audienceGrid = document.getElementById("audience-usecases-grid");
  if (audienceGrid) {
    audienceGrid.innerHTML = WHO_USES_CLOUD_PC_LIST
      .map(
        (item) => `
        <div class="offer-box" style="border-color:rgba(96,165,250,0.32);">
          <div>
            <div style="font-weight:800; font-size:0.92rem; color:#f8fafc;">${escapeText(item.icon)} ${escapeText(item.title)}</div>
            <p style="font-size:0.81rem; color:#cbd5e1; margin-top:5px; line-height:1.45;">${escapeText(item.desc)}</p>
          </div>
        </div>`
      )
      .join("");
  }

  const softGrid = document.getElementById("software-catalog-list");
  if (softGrid) {
    softGrid.innerHTML = SOFTWARE_3D_AI_LIST
      .map((item) => `<span class="offer-pill">${escapeText(item)}</span>`)
      .join("");
  }

  const gamesGrid = document.getElementById("games-catalog-list");
  if (gamesGrid) {
    gamesGrid.innerHTML = GAMES_3D_LIST
      .map((item) => `<span class="offer-pill gold">${escapeText(item)}</span>`)
      .join("");
  }

  const termsContainer = document.getElementById("terms-content-list");
  if (termsContainer) {
    termsContainer.innerHTML = TERMS_AND_CONDITIONS
      .map(
        (sec) => `
        <div class="cred-box" style="margin-top:8px;">
          <strong style="color:#93c5fd; font-size:0.9rem;">${escapeText(sec.title)}</strong>
          <p style="font-size:0.83rem; color:#cbd5e1; margin-top:4px;">${escapeText(sec.body)}</p>
        </div>`
      )
      .join("");
  }

  renderFaqSection();
}