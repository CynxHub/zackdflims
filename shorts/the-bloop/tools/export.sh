#!/usr/bin/env bash
# Mux the rendered picture (out/silent.mp4) with the mix (audio/mix.wav) into the deliverables:
#   out/the-terrifying-sound_master.mp4   high quality master (CRF 16, for re-uploads / editing)
#   web/media/the-terrifying-sound.mp4    upload copy: two-pass 12 Mb/s H.264 High (YouTube's recommended
#                                         bitrate for 1080p60 SDR), AAC 256k, faststart. This is the one in the player.
set -euo pipefail
cd "$(dirname "$0")/.."
V=out/silent.mp4; A=audio/mix.wav
test -f "$V" && test -f "$A"
ffmpeg -hide_banner -loglevel error -y -i "$V" -i "$A" -map 0:v -map 1:a -c:v libx264 -preset slow -crf 16 -pix_fmt yuv420p \
  -profile:v high -level 5.1 -r 60 -g 30 -bf 2 -c:a aac -b:a 320k -ar 48000 -shortest -movflags +faststart \
  -metadata title="The Terrifying Sound That Came From the Ocean" out/the-terrifying-sound_master.mp4
mkdir -p web/media out/pass
ffmpeg -hide_banner -loglevel error -y -i "$V" -c:v libx264 -preset slow -b:v 12M -maxrate 16M -bufsize 24M -pix_fmt yuv420p \
  -profile:v high -level 5.1 -r 60 -g 30 -bf 2 -pass 1 -passlogfile out/pass/x264 -an -f mp4 /dev/null
ffmpeg -hide_banner -loglevel error -y -i "$V" -i "$A" -map 0:v -map 1:a -c:v libx264 -preset slow -b:v 12M -maxrate 16M -bufsize 24M \
  -pix_fmt yuv420p -profile:v high -level 5.1 -r 60 -g 30 -bf 2 -pass 2 -passlogfile out/pass/x264 \
  -c:a aac -b:a 256k -ar 48000 -shortest -movflags +faststart \
  -metadata title="The Terrifying Sound That Came From the Ocean" web/media/the-terrifying-sound.mp4
ls -la out/the-terrifying-sound_master.mp4 web/media/the-terrifying-sound.mp4
