# Lattice Cloud PC — High-Speed Cloud PCs via Headscale

A modular web portal for renting **Cloud PCs** over **Headscale** with high-clock processors, high-speed **DDR5 RAM**, and capable graphics cards for **3D rendering, BIM/CAD, AI workflows, 4K/6K video editing, and 3D gaming** (including studios, institutes, and gaming cafes).

> **Key Highlights:**
> * **Minimum Plan Size:** 5 users / Cloud PCs per subscription (user PC count selector defaults to `0` until updated to `5` or more).
> * **Connectivity:** **Cloud PC** access over **Headscale** with low latency, low downtime, and high connectivity.
> * **Licensing Policy:** **BYOL (Bring Your Own License)** — users supply and manage their own software and game licenses/accounts.
> * **Perks & Billing:** 2-hour trial for registered users, `+2` free days per referral, promocodes, admin-toggleable partial payment schedules, and locked payment receipt uploads with automatic image compression.

---

## Repository Structure

```text
/
├── index.html                  # Main entry shell and UI modals
├── firestore.rules             # Hardened Firestore security rules
├── README.md                   # Project documentation
└── js/
    ├── catalog-and-terms.js    # Target audiences, 3D/AI software, 3D games, FAQ & Terms
    ├── core-and-auth.js        # Firebase init, Headscale config, helpers, auth & security
    ├── billing-and-receipts.js # PC count updates, promocodes, part payments & receipts
    └── timers-and-admin.js     # Per-user timers, milestone popouts, messages & admin panel