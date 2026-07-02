## Plan: Update Favicon

The uploaded sailboat image will be set as the site's favicon.

### Steps
1. Copy the uploaded `favicon.png` from `user-uploads://favicon.png` to `public/favicon.png`.
2. Add a favicon `<link>` entry to the `head().links` array in `src/routes/__root.tsx` pointing to `/favicon.png`.
3. Verify no stale `favicon.ico` exists in `public/` (already confirmed none present).

### Expected Result
The browser tab will display the colorful sailboat favicon instead of the default Lovable icon.