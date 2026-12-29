import type { PetBubblePhase } from "@/hooks/ai/useAiAssistant";
import { cn } from "@/lib/utils";
import type { PetEdge } from "./petDock";
import "./PixelPet.css";

export type PixelPetAnim = "idle" | "drag" | PetBubblePhase;

interface PixelPetProps {
  anim: PixelPetAnim;
  edge?: PetEdge;
  className?: string;
}

const ANIM_LABEL: Record<PixelPetAnim, string> = {
  idle: "戴红围巾的小白狗",
  listening: "侧耳听的小白狗",
  transcribing: "正在辨认语音的小白狗",
  thinking: "思考中的小白狗",
  streaming: "正在回答的小白狗",
  done: "回答完挥爪的小白狗",
  error: "困惑地摇头的小白狗",
  drag: "被拎起的小白狗",
};

export function PixelPet({ anim, edge, className }: PixelPetProps) {
  return (
    <svg
      role="img"
      aria-label={ANIM_LABEL[anim]}
      className={cn("pixel-pet inline-block", className)}
      data-anim={anim}
      data-edge={edge}
      width="64"
      height="64"
      viewBox="0 0 64 64"
      fill="#ebe9e4"
      stroke="#47423c"
      strokeWidth="1.75"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <PetFigure />
      {anim === "thinking" && (
        <path strokeWidth="2.5" fill="none" d="M48 9C48 3 57 3 57 8Q57 10 54 12L53 14M53 18V18.2" />
      )}
    </svg>
  );
}

function PetFigure() {
  return (
    <g className="pet-figure">
      <path className="pet-tail" d="M39 46C46 47 49 45 51 41C54 35 59 41 56 47C53 53 46 54 39 52Z" />
      <g className="pet-body">
        <path fill="#cec8bf" d="M23 36C19 41 19 49 21.5 54C23 57 28 56 29 53Q32 54 35 53C36 56 41 57 42.5 54C45 49 45 41 41 36Z" />
        <path stroke="none" d="M25 41H39V47Q32 53 25 47Z" />
        <path className="pet-scarf" fill="#984d39" d="M40 36C48 34 51 38 52 45C53 51 57 52 49 54C47 55 47 52 45 53C43 54 48 44 40 40Z" />
        <path fill="#a4513b" d="M22 32Q32 35 41 32C46 31 47 40 42 41Q32 43 22 40C17 39 18 31 22 32Z" />
        <path stroke="#c67a5e" strokeWidth="1.5" d="M24 36Q31 38 39 36" />
        <path className="pet-paw-left" d="M21 42C16 50 28 53 27 45" />
        <path className="pet-paw-right" d="M42 42C47 50 35 53 36 45" />
      </g>
      <g className="pet-head">
        <path d="M16 24C16 17 20 14 26 13C29 12.5 29 9 32 10C31 11 31 12 32 12C35 10 36 12 39 13C45 15 48 18 48 24C48 32 43 35 32 35S16 32 16 24Z" />
        <path className="pet-ear-left" fill="#cec8bf" d="M20 16C13 17 10 25 12 32C13 37 19 36 20 30Q20.5 27 20 23" />
        <path className="pet-ear-right" fill="#cec8bf" d="M44 16C51 17 54 25 52 32C51 37 45 36 44 30Q43.5 27 44 23" />
        <g stroke="none">
          <g className="pet-eyes" fill="#29241f">
            <rect x="22" y="21" width="5" height="5" rx="2" />
            <rect x="36" y="21" width="5" height="5" rx="2" />
            <circle cx="23.7" cy="22.6" r=".85" fill="white" />
            <circle cx="37.7" cy="22.6" r=".85" fill="white" />
          </g>
          <ellipse cx="23" cy="28" rx="2.5" ry="1.2" fill="#dea894" />
          <ellipse cx="40" cy="28" rx="2.5" ry="1.2" fill="#dea894" />
          <path className="pet-mouth" fill="#d87f71" stroke="#543933" strokeWidth="1.5" d="M28 31H35Q35 37 31.5 37Q28 37 28 31Z" />
          <path fill="#29241f" d="M28 28Q31.5 26.5 35 28Q35 31 31.5 31Q28 31 28 28" />
        </g>
        <path fill="none" strokeWidth="1.5" d="M27 31Q29 33 31.5 30Q34 33 36 31" />
      </g>
    </g>
  );
}
