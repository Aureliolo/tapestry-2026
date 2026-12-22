# The 2026 Tapestry

**Winner of [Netlify Unwrapped](https://www.netlify.com/unwrapped/), 1st place in week 2.** See it in the [official showcase](https://www.netlify.com/unwrapped/showcase/).

**Live: [tapestry-2026.netlify.app](https://tapestry-2026.netlify.app)**

![Part of the tapestry](public/share.webp)

One long embroidered cloth, woven from everyone's 2026. You type one moment of your year, and AI weaves it in as the next panel. The cloth takes one new moment a day, shared by all visitors. Once it is claimed, the next one opens at midnight, Zurich time.

## How it works

1. **Reading.** Claude Haiku reads the moment. It turns away anything sexual, hateful or violent, adverts, links and lines that name a private person. Then it writes the caption and a scene for the illustrator.
2. **Drawing.** Google's Gemini image model draws the scene, with the same style reference every time.
3. **Weaving.** Code lays down the linen, the borders, the lettering and the tree between panels, from each panel's place on the cloth. So panels woven days apart still meet.

The first panels were seeded from `scripts/seed-moments.ts`, so the cloth was not bare on the first day.

## Built on Netlify

| Part | Job |
| --- | --- |
| AI Gateway | Both models, with no provider keys to manage |
| Database | Every panel in order, the queue, the daily limit and the switches |
| Blobs | The finished pictures |
| Functions | The API, the background weave and a daily clean-up |
| Edge Functions | A preview for each panel's share link |

## Privacy

What you type is not stored as you typed it. There are no accounts. A browser id and the IP address are hashed with a salt that changes daily, and the hashes and salts are deleted within four days.

## Run your own

You need Node 26 or newer and a Netlify account on a credit-based plan. Each new panel uses credits.

```sh
npm install
npx netlify-cli login
npx netlify-cli init
npx netlify-cli env:set TAPESTRY_ADMIN_KEY "a long random string"
npx netlify-cli deploy --prod
```

The daily limit, the size of the cloth and the closing notice are rows in the `settings` table, so changing them needs no deploy. The defaults are in `src/lib/settings.ts`.

`npm run gate` runs the linter, the type checker, the tests and the checks for copied and dead code. The browser tests need Chrome installed.
