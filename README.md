# Galton Board — Interactive Probability Demonstrator

A mobile-first interactive acrylic Galton Board modeled after the **IFA.com Galton Board: Simple Edition**.

- **Turn upside down with your phone**: Uses the phone's 360° accelerometer (`DeviceMotionEvent`) so flipping your iPhone or Android upside down drains all 520 steel beads back through the 12 rows of hexagonal Pascal pegs into the upper chamber.
- **Auto-cycle & Historic Record**: Automatically records every completed trial (per-bin counts, mean μ, spread σ, and theory match %), flips upside down to reset, and aggregates all trials into a live Law of Large Numbers chart so you can see whether theory holds over time.
- **Add to Home Screen**: Works natively as a standalone full-screen PWA on iOS Safari via GitHub Pages HTTPS.

## Live App
Hosted via GitHub Pages at `https://khanimation.github.io/galton-board/`.

## Run Locally
```bash
node serve.mjs
```
- Desktop: `http://localhost:4173`
- iPhone on local Wi-Fi: `https://<your-lan-ip>:8443`
