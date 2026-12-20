// ---- Settings you may edit -------------------------------------------------
export const CONFIG = {
  VERSION: "2.0.0",     // keep in sync with web/version.json and web/sw.js  (run: node tools/bump.js 2.0.1)
  SERVER_URL: "",       // multiplayer server, e.g. "https://space-shooter.onrender.com". Empty = the website you opened
  APK_URL: "https://github.com/ayushtoppo-01/SpaceShooter/releases/latest/download/SpaceShooter.apk",   // public APK download (GitHub Releases)

  // Custom sprites (see ASSET_GUIDE.md)
  SPRITE_POINTS: "up",  // which way your ship art faces in the picture: "up" or "right"
  SPRITE_SIZES: {       // longer side of each sprite, in game units (the playfield is 600 units tall)
    player: 56, enemy: 46, boss: 150, bullet_player: 22, bullet_enemy: 18, bullet_boss: 24, powerup: 34,
  },
};
