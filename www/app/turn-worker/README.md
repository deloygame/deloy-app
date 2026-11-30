# DeLoY Messenger TURN credentials Worker

This Worker verifies a Firebase email-verified ID token and returns short-lived Cloudflare Realtime TURN credentials. The Cloudflare TURN API token never reaches the browser.

## Setup

Use Wrangler 4.36.0 or newer for the rate-limit binding in this Worker.

1. In the Cloudflare dashboard, open **Calls / Realtime > TURN** and create a TURN key. Save its `uid` as `TURN_KEY_ID` and its `secret` as `TURN_API_TOKEN`. The TURN key secret is the bearer token used by this Worker; do not create or use your general Cloudflare account API token for this.
2. Ensure `ALLOWED_ORIGINS` in `wrangler.jsonc` contains the exact origins serving the app. Add any production/custom domain before deployment.
3. Change `ratelimits[0].namespace_id` only if `914527` is already used by another rate-limit binding in your Cloudflare account; it must be a unique positive integer string.
4. From this directory, log in and deploy the Worker once:

   ```sh
   npx wrangler login
   npx wrangler deploy
   ```

5. Add the TURN key values as Worker secrets. Wrangler prompts for each value; paste it at the prompt rather than putting it in a command or source file:

   ```sh
   npx wrangler secret put TURN_KEY_ID
   npx wrangler secret put TURN_API_TOKEN
   ```

6. Copy the deployed Worker URL into `TURN_CREDENTIALS_URL` in `../turn-config.js`, then deploy the app. The browser only receives credentials with a 24-hour lifetime.

The Worker limits each authenticated user to 20 credential requests per minute per Cloudflare location. Cloudflare documents this binding as approximate and location-local, so it is abuse protection rather than a strict global quota.

Until the Worker URL is configured, calls continue using STUN only. Cloudflare currently says TURN is free when used with Realtime SFU; standalone TURN egress is billed at $0.05 per real-time GB. Check the current Realtime pricing and monitor usage before enabling it.
