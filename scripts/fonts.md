# Bundled fonts

Source: https://github.com/google/fonts (`ofl/newsreader`, `ofl/schibstedgrotesk`, `ofl/spacemono`), all SIL OFL 1.1.
Tools: fontTools (`pip install fonttools brotli`).

```sh
U='U+0020-007E,U+00A0-00FF,U+2013,U+2014,U+2018-201D,U+2022,U+2026,U+2190-2193,U+00B0,U+00B7,U+2212'
fonttools varLib.instancer Newsreader[opsz,wght].ttf opsz=36 wght=400:600 -o nr.ttf
pyftsubset nr.ttf --flavor=woff2 --unicodes=$U --layout-features='kern,liga,lnum,tnum' --output-file=public/fonts/Newsreader-roman.woff2
fonttools varLib.instancer Newsreader-Italic[opsz,wght].ttf opsz=36 wght=400 -o nri.ttf
pyftsubset nri.ttf --flavor=woff2 --unicodes=$U --layout-features='kern,liga' --output-file=public/fonts/Newsreader-italic.woff2
fonttools varLib.instancer SchibstedGrotesk[wght].ttf wght=300:700 -o sg.ttf
pyftsubset sg.ttf --flavor=woff2 --unicodes=$U --layout-features='kern,liga,tnum,lnum' --output-file=public/fonts/SchibstedGrotesk.woff2
pyftsubset SpaceMono-Regular.ttf --flavor=woff2 --unicodes=$U --layout-features='*' --output-file=public/fonts/SpaceMono-Regular.woff2
```
