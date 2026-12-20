# Music for ศึกปากซอย

No music files yet: battles use the beat synthesised in `public/js/solo/soi-sound.js`.

To add a track, put the file here (about 1 MB or less, mp3 or m4a), list it in `music.json`, and add a row below.

    { "tracks": { "battle": { "file": "battle.mp3", "gain": 1, "start": 0, "end": 61.5 } } }

Names are `hub`, `battle` and `boss`. `gain`, `start` and `end` (loop points in seconds) are optional: without them the silence that mp3 encoders add at both ends is skipped automatically.

| Track | File | Title | Author | Source | Licence | Changes |
| --- | --- | --- | --- | --- | --- | --- |
