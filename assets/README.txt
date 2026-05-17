DutySync Brand Assets Package

Included:
- DutySync_logo_concept.png
- DutySync_splash_concept.png
- DutySync_login_concept.png
- app-icon-1024.png
- adaptive-icon-1024.png
- splash-1080x1920.png
- splash-1242x2688.png
- login-preview-1080x1920.png

Suggested Expo placement:
assets/icon.png                  <- app-icon-1024.png
assets/adaptive-icon.png         <- adaptive-icon-1024.png
assets/splash.png                <- splash-1080x1920.png

Suggested app.json:
"icon": "./assets/icon.png",
"splash": {
  "image": "./assets/splash.png",
  "resizeMode": "cover",
  "backgroundColor": "#061B35"
},
"android": {
  "adaptiveIcon": {
    "foregroundImage": "./assets/adaptive-icon.png",
    "backgroundColor": "#FFF9F2"
  }
}

Note:
These are generated visual concepts. Before final App Store / Google Play release, test icon readability at small sizes and ensure no important text is used inside the app icon.
