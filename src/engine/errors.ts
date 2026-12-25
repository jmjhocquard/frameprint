export type VideoErrorCode =
  | 'not-video'
  | 'empty'
  | 'unreadable'
  | 'codec'
  | 'damaged'
  | 'no-duration'
  | 'too-short'
  | 'too-long'
  | 'inexact'
  | 'timeout';

export class VideoError extends Error {
  readonly code: VideoErrorCode;
  constructor(code: VideoErrorCode, message: string) {
    super(message);
    this.name = 'VideoError';
    this.code = code;
  }
}

const MESSAGES = {
  'not-video': "That file isn't a video. Choose an MP4 or WebM.",
  empty: 'That file is empty. Choose an MP4 or WebM.',
  unreadable: "This file can't be read. It may have changed or moved. Import it again.",
  codec: "This browser can't decode the picture in this file. Try an H.264 MP4 or a VP9 WebM.",
  damaged: 'This video is damaged or incomplete, so it stopped decoding.',
  'no-duration': "This video doesn't report its length, so it can't be sampled evenly.",
  'too-short': 'This video is too short to sample. Use at least 0.2 s.',
  'too-long': 'This video is over six hours long. Use a shorter file.',
  inexact: "This browser can't jump to exact moments in this file. Try another browser, or an MP4.",
  timeout: 'The video stopped responding. Try a shorter file.',
} satisfies Record<VideoErrorCode, string>;

export const videoError = (code: VideoErrorCode, detail = MESSAGES[code]) =>
  new VideoError(code, detail);
