# Bloomora — Emotion Garden

A calm, mobile-first web application where users can record their emotions and memories in a soothing garden atmosphere, review their emotional patterns over time, keep meaningful moments, and symbolically bury unwanted ones.

**Live Demo:** [https://bloomora-lovat.vercel.app](https://bloomora-lovat.vercel.app)

## Features

- **Emotion & Memory Logging:** Record daily feelings and personal notes in a quiet, distraction-free interface.
- **Visual Garden & Time Filters:** Track emotional entries across Weekly, Monthly, and All-Time views, alongside dedicated Garden, Map, and Suggestions tabs.
- **Symbolic Memory Burial:** Let go of unwanted thoughts by burying entries while preserving memories you want to keep.
- **Browser Persistence:** Stores user entries locally via `localStorage` so data remains available across page refreshes with no sign-up required.
- **Mobile-First Layout:** Designed as a clean, responsive mobile experience accessible directly from the browser.

## Tech Stack

- **Frontend:** React 19, Vite 8
- **Styling & Icons:** Tailwind CSS 3, Lucide React
- **State & Storage:** Browser `localStorage`
- **Deployment:** Vercel (Continuous Deployment via GitHub)

## Run Locally

```bash
git clone https://github.com/mirayyedek/bloomora.git
cd bloomora
npm install
npm run dev