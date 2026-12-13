# Expresso Horizonte

## Firebase setup

The client configuration is read from `.env.local` (already ignored by Git). Copy `.env.example` if you need to recreate it. For Cloudflare Pages or another deployment, define the same `VITE_FIREBASE_*` variables in that provider's build settings.

In Firebase Console for `expresso-horizonte-b8751`:

1. Enable Email/Password, Google, and Anonymous under **Authentication → Sign-in method**.
2. Add the site host under **Authentication → Settings → Authorized domains**. For local Google login, add `localhost` and `127.0.0.1`; also authorize the production host and the `trycloudflare.com` host when using a tunnel.
3. Create a Firestore database.
4. Publish the rules in `firestore.rules` using `firebase deploy --only firestore:rules`.
5. To grant an administrator, create `admins/{UID}` in Firestore, where `{UID}` is the account UID from Authentication. A field such as `{ "role": "admin" }` is informational; the document ID is what grants the role. Sign out and back in after granting it.
6. The developer role is assigned only to the UID in `src/roles.ts` and checked again in `firestore.rules`. That role inherits administrator permissions and is the only account allowed to create, edit, or delete announcements. Keep the UID in both files identical.

The application supports email/password registration and sign-in, Google sign-in, and anonymous visitor accounts. Users enter their own name; there is no fixed driver-name list. Schedules, profiles, and a name-only team directory are stored in Firestore and synchronized live. Any signed-in team member can open a private 1:1 conversation with another member; existing driver/admin chat history remains visible. Administrators can edit or delete every schedule, including assigned schedules, and see who selected each one.

Only administrators can create or edit schedules. Signed-in team members can choose and release available schedules, and the same restrictions are enforced by the rules in `firestore.rules`. Signed-in users can read the **Atualizações** page; only the developer can publish, edit, or delete Markdown announcements. The interface includes a dark-mode toggle that remembers each user's preference in their browser.

The rules in `firestore.rules` protect the public team directory to names and admin status, restrict conversation reads to participants (with admin moderation access), reserve schedule creation, editing, and deletion for administrators, and enforce developer-only announcement writes. Publish the updated rules after deploying this version so these permissions take effect in Firestore.

### Announcement images (Google Apps Script)

The announcement editor stores Markdown text and image metadata separately in Firestore. Images are uploaded to Google Drive through `apps-script/Code.gs`; the script validates the Firebase ID token and accepts uploads only from the configured developer UID. Drive images are shared as **Anyone with the link**, so do not upload private or sensitive images.

1. Create a Drive folder for announcement images and copy its folder ID.
2. Create a standalone project at [Google Apps Script](https://script.google.com/), paste `apps-script/Code.gs`, and add these **Project Settings → Script Properties**:
   - `FIREBASE_WEB_API_KEY`: the `VITE_FIREBASE_API_KEY` value from `.env.local`.
   - `FIREBASE_DEVELOPER_UID`: the developer UID in `src/roles.ts`.
   - `DRIVE_FOLDER_ID`: the Drive folder ID from step 1.
3. Deploy the script as a web app that executes as you and is accessible to anyone. The endpoint is publicly reachable, but each upload is checked against Firebase Authentication and the developer UID.
4. Set `VITE_GOOGLE_APPS_SCRIPT_URL` to the deployed `/exec` URL in `.env.local` and in the production host's build variables. Rebuild and deploy the app.

The Markdown renderer supports headings, lists, bold, italics, inline code, and HTTPS links; raw HTML and inline Markdown images are not rendered. Select an image separately in the editor to upload it to Drive.

The schedule form loads searchable vehicle-prefix suggestions from `PREFIXOS.csv`, organized by company. The larger selector has a tab per company and searches both company names and prefix numbers; selecting a result also fills the company field. Add one CSV row such as `"SERRAMAR","21320"` to extend the list; duplicate company/prefix pairs are removed automatically. The form still accepts prefix values typed manually.

Start the app with `npm run dev`; create a production build with `npm run build`.

Production builds emit `version.json`. The site checks it for newer releases and shows an update prompt; visitors refresh only when they choose **Atualizar agora**. If deploying to a host other than Firebase Hosting, configure it to serve `version.json` without caching.
