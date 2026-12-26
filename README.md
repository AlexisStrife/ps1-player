# PS1 player

Plays PS1 games in the browser with EmulatorJS 4.2.3 (GPL-3.0) and its PCSX ReARMed core.

- Games, BIOS files and saves stay in the browser of each device. Never commit games or BIOS files here.
- Put these files at the root of a GitHub repository, then turn on Settings > Pages > Deploy from branch.
- To use it on a PC, open `index.html` with a double-click. Keep the whole folder together.
- Games can be added as .zip, .7z, .bin, or .bin with .cue. The .7z decoder is the public domain LZMA SDK 23.01 compiled to WebAssembly.
- OpenBIOS (MIT) is included and used when no official BIOS has been added.
- `private/` holds the BIOS files for personal use. It must never be uploaded; the player works without it.
- Saves live on the device and, when signed in, in the account (Firebase, same project as Riftbinder). `firestore.rules` has the rules for both apps.
