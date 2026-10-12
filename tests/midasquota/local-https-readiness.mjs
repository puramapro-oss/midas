// Next 16 emits this marker from its own server's listening callback.
// A GET against the port would not attest ownership (it might hit a third party).
export function localChildReadiness(child) {
  let ready = false;
  let stopped = false;
  let output = '';
  const revoke = () => { stopped = true; ready = false; };
  child.stdout.on('data', chunk => {
    output = (output + chunk.toString()).slice(-2048);
    if (!stopped && /Ready in \d/.test(output)) ready = true;
  });
  child.once('error', revoke);
  child.once('exit', revoke);
  return { isReady: () => ready, revoke };
}
