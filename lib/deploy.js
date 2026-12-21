// Pages, tool texts, the homepage and the header & footer are built into the static site.
// If VERCEL_DEPLOY_HOOK_URL is set, publishing them starts a new Vercel build so the live site updates.
const rebuildConfigured = () => Boolean(process.env.VERCEL_DEPLOY_HOOK_URL);

// Awaited by the caller: on Vercel a function can be frozen as soon as it has answered,
// so the request to the hook must finish first. Never throws.
async function triggerRebuild(reason) {
  if (!rebuildConfigured()) return;
  try {
    const res = await fetch(process.env.VERCEL_DEPLOY_HOOK_URL, { method: 'POST', signal: AbortSignal.timeout(8000) });
    console.log(`Asked Vercel to rebuild the site (${reason}): ${res.status}`);
  } catch (err) {
    console.error(`Could not start a Vercel rebuild: ${err.message}`);
  }
}

module.exports = { triggerRebuild, rebuildConfigured };
