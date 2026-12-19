import { startIntro, type IntroAction, type IntroSize } from "./commandIntro";

type Message = IntroAction | { type: "start"; canvas: OffscreenCanvas; size: IntroSize };
let intro: ReturnType<typeof startIntro> | undefined;

self.onmessage = ({ data }: MessageEvent<Message>) => {
  if (data.type === "start") {
    intro = startIntro(data.canvas, data.size, (progress) => self.postMessage(progress));
  } else {
    intro?.update(data);
  }
};
