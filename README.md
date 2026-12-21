# Stathmos — Classical & Biblical Greek Alphabet Trainer

**ΣΤΑΘΜΟΣ (Stathmos)** is a static, offline-capable web application designed to help anyone master the Classical and Koine (Biblical) Greek alphabet—majuscule, minuscule, final sigma (`ς`), vowel diphthongs, and direct letter-to-phoneme decoding.

Built with vanilla HTML, CSS, and ES6+ JavaScript, with **zero build step** and ready for GitHub Pages.

## Features

- **The Aegean Voyage (6 Ports):** Progress sequentially across **Athens**, **Corinth**, **Ephesus**, **Alexandria**, **Delphi**, and **Patmos** (8 Greek vowel diphthongs). Per-item harbor beacon lanterns light up as each letter or diphthong reaches `Mastered`. The daily new-card setting is a **recommendation / session batch size only**—you can always keep learning new letters and unlocking ports at your own pace.
- **Sound-First Pedagogy:** Drills prioritize the phoneme (`/k/`, `/g/`, `/a/`) and audio over letter names (*Show Letter Names* toggle is off by default in Settings).
- **Paired-to-Split SRS Lifecycle:** Letters start paired (`Δ δ`, or `Σ σ ς` for Sigma). When a paired card reaches an interval of **3+ days**, it automatically splits into independent Majuscule, Minuscule (and Final for Sigma) cards initialized at 1 day. Split cards reach **Mastered** at **14+ days**. Review intervals are capped at **7 days** until a card completes **5 scheduled passes**, with a **30-day maximum** overall; reviewing a card early pushes it out by the same interval from today without inflating the delay.
- **6 Exercise Modes:**
  1. **Sound-Out** (`Letter → Phoneme`) with binary self-grading (**Not Yet / Knew It**).
  2. **Sound Match** (`Letter → 3 Auto-Play Phonemes`) with sequential highlight and separate Listen / Choose buttons.
  3. **Sound Check** (`Letter ↔ Single Sound`) quick **No / Yes** audio verification.
  4. **Dictation Tile** (`Phoneme → Letter`) with lookalike-weighted distractors.
  5. **Case Match** (`Majuscule ↔ Minuscule`) pure visual wiring.
  6. **Blending Board** (unlocks at Port 2) with 56 progressive 2- and 3-tile syllables (including Port 6 consonant + diphthong blends).
- **Configurable Multi-User Profiles:** Fresh browsers start with a clean onboarding prompt so each learner enters their own name (or imports a JSON backup). Family members and friends can add, rename, switch, or delete learner profiles anytime from the header dropdown or **Settings → Learner Profiles**. Each profile stores isolated progress locally in `localStorage` (`stathmos_v1_<slug>`).

## Running Locally

Because browsers restrict `fetch()` on `file://` URLs, serve the folder with any static HTTP server:

```bash
# Option 1: Node (zero install)
npx serve .

# Option 2: Python 3
python -m http.server 8000
```

Then open `http://localhost:3000` (or `http://localhost:8000`).

## Audio Files (`.m4a`)

All 32 **phoneme-only** clips live in `./assets/audio/` (`alpha.m4a`–`omega.m4a`) and `./assets/audio/diphthongs/` (`ai.m4a`–`ui.m4a`). Separated **letter-name** clips for the 24 single letters live in `./assets/audio/names/` and are available on demand in Sound-Out drills (when *Show Letter Names* is enabled) and in **Settings → Audio Test & File Mapping**. If any clip is missing, Stathmos gracefully falls back to displaying the IPA and English cue without breaking drills.

| Port | Letter | File Name |
| --- | --- | --- |
| 1 · Athens | `Α α` Alpha | `alpha.m4a` |
| 1 · Athens | `Ε ε` Epsilon | `epsilon.m4a` |
| 1 · Athens | `Ι ι` Iota | `iota.m4a` |
| 1 · Athens | `Ο ο` Omicron | `omicron.m4a` |
| 1 · Athens | `Τ τ` Tau | `tau.m4a` |
| 1 · Athens | `Κ κ` Kappa | `kappa.m4a` |
| 2 · Corinth | `Β β` Beta | `beta.m4a` |
| 2 · Corinth | `Η η` Eta | `eta.m4a` |
| 2 · Corinth | `Ν ν` Nu | `nu.m4a` |
| 2 · Corinth | `Ρ ρ` Rho | `rho.m4a` |
| 2 · Corinth | `Χ χ` Chi | `chi.m4a` |
| 3 · Ephesus | `Λ λ` Lambda | `lambda.m4a` |
| 3 · Ephesus | `Μ μ` Mu | `mu.m4a` |
| 3 · Ephesus | `Σ σ ς` Sigma | `sigma.m4a` |
| 3 · Ephesus | `Π π` Pi | `pi.m4a` |
| 3 · Ephesus | `Δ δ` Delta | `delta.m4a` |
| 4 · Alexandria | `Γ γ` Gamma | `gamma.m4a` |
| 4 · Alexandria | `Θ θ` Theta | `theta.m4a` |
| 4 · Alexandria | `Φ φ` Phi | `phi.m4a` |
| 4 · Alexandria | `Υ υ` Upsilon | `upsilon.m4a` |
| 4 · Alexandria | `Ω ω` Omega | `omega.m4a` |
| 5 · Delphi | `Ζ ζ` Zeta | `zeta.m4a` |
| 5 · Delphi | `Ξ ξ` Xi | `xi.m4a` |
| 5 · Delphi | `Ψ ψ` Psi | `psi.m4a` |
| 6 · Patmos | `ΑΙ αι` Alpha-Iota | `diphthongs/ai.m4a` |
| 6 · Patmos | `ΑΥ αυ` Alpha-Upsilon | `diphthongs/au.m4a` |
| 6 · Patmos | `ΕΙ ει` Epsilon-Iota | `diphthongs/ei.m4a` |
| 6 · Patmos | `ΕΥ ευ` Epsilon-Upsilon | `diphthongs/eu.m4a` |
| 6 · Patmos | `ΗΥ ηυ` Eta-Upsilon | `diphthongs/eu-eta.m4a` |
| 6 · Patmos | `ΟΙ οι` Omicron-Iota | `diphthongs/oi.m4a` |
| 6 · Patmos | `ΟΥ ου` Omicron-Upsilon | `diphthongs/ou.m4a` |
| 6 · Patmos | `ΥΙ υι` Upsilon-Iota | `diphthongs/ui.m4a` |

Use **Settings → Audio Test & File Mapping** to verify clips after adding them.

## Keyboard Shortcuts

- **Sound-Out:** `Space` to reveal / play audio, `R` to replay, `1` Not Yet, `2` Knew It.
- **Sound Match:** `Space` or `R` to replay all 3 sounds, `1`–`3` to choose a sound, `Enter` to continue after a miss.
- **Sound Check:** `Space` or `R` to replay, `1` No, `2` Yes, `Enter` to continue after a miss.
- **Dictation Tile:** `Space` or `R` to replay, `1`–`6` to choose a tile, `Enter` to continue after a miss.
- **Case Match:** `1`–`4` to choose the opposite-case partner, `Enter` to continue after a miss.
- **Harbor Watch Complete:** `1`–`3` to choose an option, `Enter` / `Space` for the primary action, `Esc` to return to the Map.
- **Blending Board:** `Space` to play syllable audio (when available) or blend/separate, `B` to blend/separate, `←` / `→` to step through syllables.

## Deploying to GitHub Pages

1. Push the `main` branch to GitHub.
2. In the repository settings, open **Pages**.
3. Under **Source**, choose **Deploy from a branch**, select `main` and `/ (root)`, and click **Save**.
