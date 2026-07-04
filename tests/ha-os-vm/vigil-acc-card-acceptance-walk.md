# Vigil card HAOS acceptance walk

This checklist is for a real Home Assistant OS browser run. It is not collected
by `yarn test`; it proves the media, live video, correction, and reload loop in
the actual Home Assistant frontend.

## acceptance_http_lan_review_and_correct_walk

Origin: `http://192.168.95.249:8123`

- Confirm the Vigil config entry is loaded.
- Open a dashboard with the Vigil-enabled Advanced Camera Card.
- Confirm the detection feed populates through `vigil/events/list`.
- Confirm each detection image loads from the Home Assistant origin as a signed
  `/api/vigil/media/...` snapshot URL with `authSig`.
- Use a known-online synthetic or fixture camera for the live tile proof.
- Confirm that known-online live tile is not black by sampling rendered video
  pixels and recording nonzero/nonblack pixel evidence.
- Confirm that known-online live tile is moving by capturing two frames at
  least one second apart and recording frame-difference evidence.
- Separately set or select an unavailable `camera.<slug>` entity and confirm it
  renders the explicit offline state, not a black live tile and not a static
  snapshot standing in for live.
- Open a detection with a clip and confirm inline playback uses
  `media_source/resolve_media`, returns a Home Assistant origin URL, and supports
  a ranged `206` clip fetch.
- Click `Name...` on a real unknown person detection, enter `Roshan`, and wait
  for the same row to read back `Roshan` from `vigil/events/list`.
- Reload the dashboard and confirm `Roshan` is still present from the fresh
  event read, not from an in-browser optimistic state.
- Repeat the naming path for `Max` on a dog event.
- Separately correct detections with the remaining correction paths available
  in the test data: Looks right, known wrong-class chip, Other text, and
  Nothing there.
- Open why detail for the same detection and confirm provenance plus recorded
  corrections are visible, newest correction first, including recognition
  name, score, matched reference label, and enrolling correction id where the
  row is a later recognized sighting, with no camera URL or password shown.
- Disconnect WAN access and repeat the read, why, media, and correction steps on
  the LAN origin.

## acceptance_https_nabu_review_and_correct_walk

Origin: `https://qam8kbkjen7a4ryrqpd8em22mccirkoz.ui.nabu.casa`

- Repeat the local walk against the HTTPS origin with HTTPS browser storage
  state.
- Use the same known-online synthetic or fixture camera for the HTTPS live tile
  proof.
- Confirm the HTTPS live tile is not black by sampling rendered video pixels and
  recording nonzero/nonblack pixel evidence.
- Confirm the HTTPS live tile is moving by capturing two frames at least one
  second apart and recording frame-difference evidence.
- Separately prove the unavailable camera path renders the explicit offline
  state over HTTPS.
- Confirm every image and video request stays on the Home Assistant origin.
- Confirm the browser console has no mixed-content or blocked-subresource error.
- Confirm no media request targets the Vigil box directly.
- Confirm clip playback still supports a ranged `206` response through Home
  Assistant.
- Name a detection remotely, reload over HTTPS, and confirm the server
  authoritative name still appears from the fresh event read.
- Run `scripts/vigil-owner-smoke.mjs` twice against fresh unknown detections:
  once with `VIGIL_SMOKE_ENROLL_NAME=Roshan` and once with
  `VIGIL_SMOKE_ENROLL_NAME=Max`.
