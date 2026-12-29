// A pen-and-ink cover. Keep the artwork at a fixed aspect ratio when the page narrows.
function Cypress({ x, y, h }: { x: number; y: number; h: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${h / 60})`}>
      <path d="M0 0v-20" strokeWidth="2" />
      <path fill="currentColor" d="M-1-5Q-9-3-6-27L-5-26Q0-81 4-47L6-21Q8-3-1-5Z" />
      <path stroke="#f7f4ec" strokeWidth=".7" d="M-3-16l2-18m-3 11 1-9" />
    </g>
  )
}
function Cottage({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="#faf8f0">
      <path d="M0 0v-20l14-15 14 15V0Zm28 0h30v-20H28Z" />
      <path
        fill="currentColor"
        d="M12-35l32-1 16 17-32-1ZM9 0v-13h7V0Zm26-9v-7h5v7zm13 0v-7h5v7zM32-32v-10h5v10Z"
      />
    </g>
  )
}
export function Lake({ progress }: { progress: number }) {
  return (
    <div className="cover" aria-hidden>
      <svg
        viewBox="0 0 1200 180"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <defs>
          <pattern
            id="hatch"
            width="5"
            height="9"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(38)"
          >
            <path d="M1 0V9" strokeWidth="1.2" />
          </pattern>
          <pattern id="dots" width="5" height="5" patternUnits="userSpaceOnUse">
            <path d="M1 1h.1M4 4h.1" strokeWidth=".85" />
          </pattern>
        </defs>
        <path fill="#f6f3eb" stroke="none" d="M0 0H1200V180H0Z" />
        <circle cx="730" cy="71" r="43" fill="#f7c756" stroke="none" />
        <g strokeWidth="1.1">
          <path d="M112 51q20-8 34-7 18-25 44-12 31-27 63 5 20-6 34 6l34 3-160 5M852 36q18-4 36-4 11-14 32-9 28-28 61 4 26-3 38 5l38 2-155 3" />
          <path d="m366 57 86-2m-33-4 54-1m336 10 50-1m-598 4 24-1" />
        </g>
        <path
          strokeWidth="2"
          d="M536 36q7 0 11 6 3-8 13-10m12-11q6 0 9 5 2-6 9-7m-1 33q5-1 9 3 2-6 8-6m-116 6q4 0 7 4 1-4 7-6"
        />
        <path
          fill="#f6f3eb"
          d="M0 92Q173 50 255 84T406 88Q465 60 544 94Q622 66 683 96Q740 76 783 94Q847 63 943 90L1200 62V121H0Z"
        />
        <path fill="url(#dots)" stroke="none" d="M326 103Q445 63 544 94L615 111Q775 76 814 94L910 120H410Z" />
        <path
          fill="#f6f3eb"
          d="M0 70Q110 50 257 101Q373 57 556 112L647 122H0ZM1200 59Q1050 35 909 89Q832 90 762 117H1200Z"
        />
        <path fill="url(#hatch)" d="M1200 61Q1070 38 919 88Q1085 64 1200 125Z" />
        <path
          d="M391 90q97 5 142 23M454 101q40 5 64 14M876 99q-48 1-91 14M0 120l1200-2M536 126h78m19 0h22m41-2h102m-90 6h54m-104 5 77-1m-175 5 53-1m141-2h100m-49 9 55-1m-172 8h24m-5 13h124m-43-8 58-1m-48 18h54"
          strokeWidth="1"
        />
        <g style={{ transform: `translateX(${550 + progress * 180}px)`, transition: 'transform 1s linear' }}>
          <path d="M0 147h36l-6 5H7Z" fill="currentColor" />
          <path d="M18 145v-34l-15 33ZM21 119l12 25H21Z" fill="white" />
          <path d="M5 156h25m-15 4h7" />
        </g>
        <path fill="currentColor" d="M0 67Q90 65 196 99T445 114Q503 117 541 133L0 135Z" />
        <path fill="#f6f3eb" d="M0 80Q104 70 264 121Q348 91 526 135L380 147 0 150Z" />
        <Cottage x={318} y={116} s={0.76} />
        <Cottage x={374} y={117} s={0.54} />
        {[
          [261, 121, 67],
          [281, 120, 85],
          [300, 117, 52],
          [420, 119, 48],
          [436, 121, 63],
          [451, 124, 35],
          [1015, 107, 70],
          [1042, 105, 92],
          [1060, 103, 64],
          [1080, 102, 81],
        ].map(([x, y, h]) => (
          <Cypress key={x} {...{ x, y, h }} />
        ))}
        <path fill="#f6f3eb" d="M1200 95Q1097 78 918 117L819 139Q896 143 1014 158L1200 177Z" />
        <Cottage x={932} y={117} s={0.82} />
        <Cottage x={887} y={126} s={0.58} />
        <path fill="url(#dots)" d="M1200 100Q1064 79 819 139Q1046 100 1200 143Z" />
        <path fill="#f6f3eb" d="M0 110Q170 68 367 131Q480 164 666 180H0ZM1200 117Q1042 106 823 180H1200Z" />
        <path
          fill="url(#hatch)"
          d="M0 111Q150 75 315 117Q135 103 0 174ZM1200 117Q1030 104 823 180H934Q1040 141 1200 117Z"
        />
        <path d="M12 180Q192 80 427 153M110 180Q221 105 479 167M219 180Q318 130 515 176M942 180Q1050 147 1160 143" />
        <path fill="currentColor" d="M0 140Q143 123 329 180H0ZM1200 116Q1125 127 991 180H1200Z" />
      </svg>
    </div>
  )
}
