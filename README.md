# SkyStack

An original 8×8 browser puzzle. No build step or package downloads are required.

## Play right away

Extract the entire ZIP. Open **PLAY.html** for the self-contained guest game in Chrome, Edge, Safari or Firefox. For Supabase accounts use the server instructions below. On Windows you can also double-click **Play.bat**. Keep the files together.

Try dragging the orange bar into the three empty squares in row five. You should get 115 points. You can also tap a piece, then tap the top-left corner of its bounding box. On a keyboard, use 1–3, the arrow keys and Enter. Escape cancels a selection or pauses.

- Clear a row or column by filling all eight squares. Use all three pieces for a new tray.
- Each square earns 5 points. Clearing N lines on a move adds 100 × N × (N + bonus). The bonus counts consecutive previous clearing moves, up to four. A move without a clear resets the combo.
- A run ends when none of the remaining pieces fit. To bank an unfinished score, choose Pause and then Finish & save. Restart discards the board.
- Guest mode stores an unfinished board, a best score and the top 20 completed runs in browser storage if available. Some browsers restrict storage on local files. Use the Node server for more reliable persistence. File and server play use separate storage.
- Global rankings include the highest verified score per account, up to 50 players. Guest results stay local.

## Connect your Supabase project

The ZIP contains no real keys. The login form and global scores require the included Node server. Use Node.js 22.14+ or 24 LTS.

1. Create a Supabase project. Open the SQL Editor, paste **schema.sql** and run it once. Keep the Data API enabled with the public schema exposed. The table has row-level security enabled. Only the server role receives leaderboard permissions.
2. Enable email/password signup in Supabase Authentication. Enable email confirmation and set the minimum password length to 12 in the provider settings. Set the Site URL to http://localhost:3000/login for local testing. Change it to your HTTPS login URL when deploying. Users should confirm by email if prompted, then return and log in.
3. Copy **.env.example** to **.env** beside server.js. On Windows, open PowerShell in the extracted SkyStack directory and run the following commands.

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

4. Fill in the project's HTTPS URL (https://YOUR-PROJECT-REF.supabase.co), publishable key (sb_publishable_…) and secret key (sb_secret_…) from Supabase project settings. Use the new key formats. Never put the secret in public/, client scripts, chat, source control or a shared ZIP. Save the file.
5. From that directory run `node server.js`. Open http://localhost:3000/login using that exact hostname. The home screen at http://localhost:3000 also has a Log in button. Keep the terminal open and use Ctrl+C to stop. Restart the server after changing settings.
6. Create a nickname with 3–16 letters, digits or underscores. Pick a nickname you are comfortable showing publicly. After login, clear row five and finish the run. Open Leaderboard and check the global list. Reload and confirm that your best score remains. You can log out from the account button.

If the form is disabled, check that you opened the server address and that all three Supabase settings are filled. If scores fail to save, verify the SQL migration, Data API settings and key types. For email delivery beyond development, configure your own SMTP service in Supabase.

## Hosting and limits

Use a single Node server behind an HTTPS reverse proxy. Set APP_ORIGIN to the exact public HTTPS origin with no trailing slash, set PORT to the internal listening port and use private environment variables for the keys. Serve only through the Node server. Keep the internal HTTP port private. Local HTTP is for loopback development only. Enforce HTTPS and per-client request limits at the proxy. The basic login throttle uses the immediate peer address, so users behind one proxy share the limit.

Supabase Auth handles salted bcrypt password hashes. The app forwards credentials to Supabase over HTTPS and does not save passwords. The server issues a random HttpOnly, SameSite=Lax session cookie with Secure on HTTPS. Supabase tokens are not sent back by the login API. Confirmation links can include a URL fragment, which the app clears. No third-party scripts are required.

Sessions and ranked run seeds are kept in server memory for up to an hour or the Supabase access-token lifetime, whichever is shorter. A server restart signs users out. A reload or a new tab starts a fresh ranked run and replaces the prior one. Finish before refreshing or signing out. Ranked runs cap at 10,000 moves. Scores are recalculated on the server from moves before saving. This checks move legality but does not detect automated play. For larger deployments use a shared session store and a per-user rate limiter.

## Tests

Run `node --test` from the SkyStack folder. The tests use Node's built-in runner, a simulated Supabase transport and a minimal input harness. No project credentials are needed. Before public release test a real account, email confirmation, leaderboard persistence and drag performance on the phones and browsers you plan to support.

## Reference

- [Supabase password security](https://supabase.com/docs/guides/auth/password-security)
- [Project API keys](https://supabase.com/docs/guides/getting-started/api-keys)
- [Row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- Nunito Bold is bundled under the SIL Open Font License in public/OFL.txt.
