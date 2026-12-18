export function BloomLogo({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400" className={className} aria-hidden="true">
      <defs>
        <filter id="bloomBlur" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="7" />
        </filter>

        <filter id="rayGlow" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="2.5" result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>

        <filter id="ringFeather" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="1.8" />
        </filter>

        <filter id="coreFlare" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="4" />
        </filter>

        <linearGradient id="thickRayGrad" gradientUnits="userSpaceOnUse" x1="50" y1="0" x2="175" y2="0">
          <stop offset="0%" stopColor="#FFF5D6" stopOpacity="1" />
          <stop offset="18%" stopColor="#E0B15A" stopOpacity="0.95" />
          <stop offset="55%" stopColor="#A67B37" stopOpacity="0.7" />
          <stop offset="100%" stopColor="#A67B37" stopOpacity="0" />
        </linearGradient>

        <linearGradient id="midRayGrad" gradientUnits="userSpaceOnUse" x1="50" y1="0" x2="160" y2="0">
          <stop offset="0%" stopColor="#E8C272" stopOpacity="0.95" />
          <stop offset="35%" stopColor="#A67B37" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#A67B37" stopOpacity="0" />
        </linearGradient>

        <linearGradient id="thinRayGrad" gradientUnits="userSpaceOnUse" x1="50" y1="0" x2="152" y2="0">
          <stop offset="0%" stopColor="#B88D48" stopOpacity="0.9" />
          <stop offset="50%" stopColor="#9E7332" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#9E7332" stopOpacity="0" />
        </linearGradient>

        <radialGradient id="ambientBloom" cx="56%" cy="50%" r="42%">
          <stop offset="28%" stopColor="#F7D58B" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#B88940" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#A67B37" stopOpacity="0" />
        </radialGradient>

        <mask id="innerCutout" maskUnits="userSpaceOnUse" x="0" y="0" width="400" height="400">
          <rect width="400" height="400" fill="#ffffff" />
          <circle cx="200" cy="200" r="53" fill="#000000" filter="url(#ringFeather)" />
        </mask>
      </defs>

      <g mask="url(#innerCutout)">
        <circle cx="200" cy="200" r="165" fill="url(#ambientBloom)" />

        <g transform="translate(200, 200)" filter="url(#bloomBlur)" opacity="0.75">
          <polygon points="50,-8 178,-1 178,1 50,8" fill="url(#thickRayGrad)" transform="rotate(0)" />
          <polygon points="50,-8 176,-1 176,1 50,8" fill="url(#thickRayGrad)" transform="rotate(15)" />
          <polygon points="50,-8 176,-1 176,1 50,8" fill="url(#thickRayGrad)" transform="rotate(-15)" />
          <polygon points="50,-7 172,-1 172,1 50,7" fill="url(#thickRayGrad)" transform="rotate(30)" />
          <polygon points="50,-7 172,-1 172,1 50,7" fill="url(#thickRayGrad)" transform="rotate(-30)" />
          <polygon points="50,-6 168,-1 168,1 50,6" fill="url(#thickRayGrad)" transform="rotate(45)" />
          <polygon points="50,-6 168,-1 168,1 50,6" fill="url(#thickRayGrad)" transform="rotate(-45)" />
          <polygon points="50,-5 162,-1 162,1 50,5" fill="url(#thickRayGrad)" transform="rotate(60)" />
          <polygon points="50,-5 162,-1 162,1 50,5" fill="url(#thickRayGrad)" transform="rotate(-60)" />
          <polygon points="50,-4 155,-1 155,1 50,4" fill="url(#thickRayGrad)" transform="rotate(75)" />
          <polygon points="50,-4 155,-1 155,1 50,4" fill="url(#thickRayGrad)" transform="rotate(-75)" />
        </g>

        <g transform="translate(200, 200)">
          <g filter="url(#rayGlow)">
            <polygon points="50,-5.5 174,0 50,5.5" fill="url(#thickRayGrad)" transform="rotate(0)" />
            <polygon points="50,-5.3 172,0 50,5.3" fill="url(#thickRayGrad)" transform="rotate(11.25)" />
            <polygon points="50,-5.3 172,0 50,5.3" fill="url(#thickRayGrad)" transform="rotate(-11.25)" />
            <polygon points="50,-5.0 170,0 50,5.0" fill="url(#thickRayGrad)" transform="rotate(22.5)" />
            <polygon points="50,-5.0 170,0 50,5.0" fill="url(#thickRayGrad)" transform="rotate(-22.5)" />
            <polygon points="50,-4.6 168,0 50,4.6" fill="url(#thickRayGrad)" transform="rotate(33.75)" />
            <polygon points="50,-4.6 168,0 50,4.6" fill="url(#thickRayGrad)" transform="rotate(-33.75)" />
            <polygon points="50,-4.2 165,0 50,4.2" fill="url(#thickRayGrad)" transform="rotate(45)" />
            <polygon points="50,-4.2 165,0 50,4.2" fill="url(#thickRayGrad)" transform="rotate(-45)" />
            <polygon points="50,-3.8 162,0 50,3.8" fill="url(#thickRayGrad)" transform="rotate(56.25)" />
            <polygon points="50,-3.8 162,0 50,3.8" fill="url(#thickRayGrad)" transform="rotate(-56.25)" />
            <polygon points="50,-3.4 159,0 50,3.4" fill="url(#midRayGrad)" transform="rotate(67.5)" />
            <polygon points="50,-3.4 159,0 50,3.4" fill="url(#midRayGrad)" transform="rotate(-67.5)" />
            <polygon points="50,-2.9 156,0 50,2.9" fill="url(#midRayGrad)" transform="rotate(78.75)" />
            <polygon points="50,-2.9 156,0 50,2.9" fill="url(#midRayGrad)" transform="rotate(-78.75)" />
          </g>

          <polygon points="50,-2.3 154,0 50,2.3" fill="url(#midRayGrad)" transform="rotate(90)" />
          <polygon points="50,-2.3 154,0 50,2.3" fill="url(#midRayGrad)" transform="rotate(-90)" />
          <polygon points="50,-1.9 151,0 50,1.9" fill="url(#thinRayGrad)" transform="rotate(101.25)" />
          <polygon points="50,-1.9 151,0 50,1.9" fill="url(#thinRayGrad)" transform="rotate(-101.25)" />
          <polygon points="50,-1.6 149,0 50,1.6" fill="url(#thinRayGrad)" transform="rotate(112.5)" />
          <polygon points="50,-1.6 149,0 50,1.6" fill="url(#thinRayGrad)" transform="rotate(-112.5)" />

          <polygon points="50,-1.3 147,0 50,1.3" fill="url(#thinRayGrad)" transform="rotate(123.75)" />
          <polygon points="50,-1.3 147,0 50,1.3" fill="url(#thinRayGrad)" transform="rotate(-123.75)" />
          <polygon points="50,-1.1 146,0 50,1.1" fill="url(#thinRayGrad)" transform="rotate(135)" />
          <polygon points="50,-1.1 146,0 50,1.1" fill="url(#thinRayGrad)" transform="rotate(-135)" />
          <polygon points="50,-1.0 145,0 50,1.0" fill="url(#thinRayGrad)" transform="rotate(146.25)" />
          <polygon points="50,-1.0 145,0 50,1.0" fill="url(#thinRayGrad)" transform="rotate(-146.25)" />
          <polygon points="50,-0.9 145,0 50,0.9" fill="url(#thinRayGrad)" transform="rotate(157.5)" />
          <polygon points="50,-0.9 145,0 50,0.9" fill="url(#thinRayGrad)" transform="rotate(-157.5)" />
          <polygon points="50,-0.85 144,0 50,0.85" fill="url(#thinRayGrad)" transform="rotate(168.75)" />
          <polygon points="50,-0.85 144,0 50,0.85" fill="url(#thinRayGrad)" transform="rotate(-168.75)" />
          <polygon points="50,-0.85 144,0 50,0.85" fill="url(#thinRayGrad)" transform="rotate(180)" />
        </g>

        <path
          d="M 200 144 A 56 56 0 0 1 200 256"
          fill="none"
          stroke="#FFF6DB"
          strokeWidth="5"
          strokeLinecap="round"
          filter="url(#coreFlare)"
          opacity="0.9"
        />
      </g>
    </svg>
  );
}
