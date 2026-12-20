# Music for ตลาดนัดไม่มีวันหลับ

No music files yet: until a track is listed, `public/js/solo/market-sound.js` plays a soft evening-fair waltz made in the browser. The tune was written for this game and uses no samples.

To add a track, put the file here (about 1 MB or less, mp3 or m4a), list it in `music.json`, and add a row below.

    { "tracks": { "market": { "file": "market.mp3", "gain": 1, "start": 0, "end": 61.5 } } }

Names: `market` (normal), `gold` (golden minute), or a place id (`fair`, `rail`, `float`, `roof`, `beach`, `air`) which is preferred over `market` there. `gain`, `start` and `end` (loop points in seconds) are optional.

| Track | File | Title | Author | Source | Licence | Changes |
| --- | --- | --- | --- | --- | --- | --- |
