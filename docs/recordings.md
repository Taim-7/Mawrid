# Captions and local recordings

### A YouTube video has captions
Open the video in YouTube, open its description, then choose **Show transcript** if available. A viewer can use that panel for the video’s existing captions. Paste an excerpt into **تفريغ تسجيل +** only if you are allowed to copy and use it. Add the video link and the speaker or channel yourself. If the transcript was automatically generated, choose **تلقائي من YouTube**. See [the official transcript instructions](https://support.google.com/youtube/answer/15930243).

If you edit the video’s captions, [YouTube Studio can download the caption track](https://support.google.com/youtube/answer/2734705). The [official caption download API](https://developers.google.com/youtube/v3/docs/captions/download) likewise requires permission to edit the captions, rather than granting arbitrary viewers downloads. Mawrid does not call that API, fetch a track directly, or use a third-party site to download or transcribe a video. Check the [YouTube Terms](https://uk.youtube.com/t/terms) and permission for your intended reuse.

### No captions, but you have permission to transcribe a local recording
Use your own existing transcription tool and import the resulting TXT, SRT, or VTT. If you already have FFmpeg, [whisper.cpp](https://github.com/ggml-org/whisper.cpp), and a **multilingual** model on your computer, this is an optional offline example. Change the filenames and use a new output prefix.

~~~sh
ffmpeg -n -i "lesson.m4a" -vn -ar 16000 -ac 1 -c:a pcm_s16le "lesson-atlas.wav"
whisper-cli -m "models/ggml-small.bin" -f "lesson-atlas.wav" -l ar -osrt -of "lesson-atlas"
~~~

On Windows, use your installed executable paths if those commands are not on PATH. The second command creates lesson-atlas.srt. In Mawrid, open it and choose **تفريغ آلي محلي**. Check Arabic names, quotations, and timestamps against the recording before relying on them. If the recording or captions are not available to you with permission, leave the source out or import a passage you are allowed to use. There is no remote fallback.

Mawrid handles the files locally. Scope a transcript to a named pack and āyah range; this only labels its relevance and does not map the spoken words to the individual āyahs. If a saved excerpt overlaps the export, its text is kept in full rather than clipped on an inferred boundary.
