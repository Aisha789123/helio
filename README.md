# Helio

An interactive 3D solar system that runs in the browser. It opens on where the planets really are today, and you can spin it around, zoom in, and click a planet to fly over and read about it.

There's also a birthday view: enter your date of birth and the planets wind back to where they were that day. It shows how old you are on each planet and what the Moon looked like that night.

![Helio](assets/og-image.jpg)

## What's in it

- The Sun, all eight planets and our Moon, with real textures, axial tilts and day lengths
- Planet positions worked out from JPL's Keplerian elements (Standish), Moon phase from Meeus
- Time controls: pause, speed up to a year per second, jump back to today
- A short warp-speed intro, a nebula sky and glowing orbit trails, all drawn with small shaders in `js/shaders/`
- "Through the galaxy": the Sun moves through space and every planet draws a spiral behind it. The tilt between the planets' orbits and the Sun's path is real (about 60 degrees); the speed is not
- Cinematic mode for screen recordings: press C (or the Cinematic button, or open the page with `?cinematic=1`). All interface disappears and a 20 second camera film loops: warp, Saturn's rings, Earth at night, the whole system and the galaxy spirals. Esc or a tap stops it. It's framed for both 16:9 and 9:16
- Facts from the NASA Planetary Fact Sheet, kept in `js/data/planets.js`

Sizes and distances are squashed so everything fits on one screen. Directions and order are real; the scale isn't.

## Running it

There's no build step. ES modules don't load from `file://`, so serve the folder with any static server, for example:

```
python -m http.server
```

Then open http://localhost:8000. It also works as-is on GitHub Pages.

Three.js (r170) is included in `vendor/`, and the fonts are in `assets/fonts/`, so the site doesn't need any CDN.

## Credits

- Planet textures: [Solar System Scope](https://www.solarsystemscope.com/textures/) (CC BY 4.0)
- Planet data: [NASA Planetary Fact Sheet](https://nssdc.gsfc.nasa.gov/planetary/factsheet/)
- Orbital elements: E.M. Standish, JPL, "Keplerian Elements for Approximate Positions of the Major Planets"
- Fonts: Instrument Serif and Space Grotesk (SIL Open Font License)
- [Three.js](https://threejs.org) (MIT)

Made by Aisha.
