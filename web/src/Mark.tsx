// The pin sits outside the original logomark. The drop uses Blood's source path.
export function Mark({ cycle }: { cycle: number }) {
  return (
    <svg className="mark" viewBox="0 0 78 63" fill="none" aria-hidden="true">
      <image href="./arbitrum.svg" x="0" y="3" width="48" height="54.2" />
      <path d="M46 37L69 12L49 38Z" fill="currentColor" />
      <circle cx="69" cy="12" r="4" fill="var(--paper)" stroke="currentColor" strokeWidth="2.2" />
      <path d="M43 33l-2 -4m0 9h-5m16 2l5 1" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="46" cy="38" r="2.6" fill="#dc1f3a" />
      <g transform="translate(46 37)">
        <g className={cycle ? "bleed" : ""} key={cycle}>
          <path
            transform="scale(.055) translate(-512 -297.48)"
            d="M494.75 307.36a20 20 0 0 1 34.5 0L648.24 510a158 158 0 1 1-272.48 0Z"
            fill="#dc1f3a"
          />
        </g>
      </g>
    </svg>
  )
}

export function Wordmark() {
  return (
    <h1 aria-label="First Blood">
      <svg className="wordmark" viewBox="0 0 1898 376" fill="currentColor" aria-hidden="true">
        <defs>
          <filter
            id="ink"
            x="-5%"
            y="-6%"
            width="110%"
            height="112%"
            colorInterpolationFilters="sRGB"
          >
            <feTurbulence
              type="fractalNoise"
              baseFrequency="0.00346 0.00449"
              numOctaves="2"
              seed="3"
              result="n"
            />
            <feDisplacementMap
              in="SourceGraphic"
              in2="n"
              scale="13.74294"
              xChannelSelector="R"
              yChannelSelector="G"
            />
          </filter>
        </defs>
        <g filter="url(#ink)" transform="translate(10 14)">
          <path
            d="M0 0H147V67H75V123H143V188H75V347H0Z M168 0H242V347H168Z M272 0H379Q451 0 451 82V110Q451 150 418 163Q450 171 450 210V346H376V215Q376 191 359 191H346V347H272Z M346 59V131H358Q377 131 377 112V76Q377 59 358 59Z"
            fillRule="evenodd"
          />
          <path d="M565 -3Q652 -3 652 84V107H580V81Q580 56 565 56Q548 56 548 80Q548 98 561 112L619 170Q657 208 657 253Q657 350 565 350Q474 350 474 262V232H548V269Q548 291 565 291Q582 291 582 264Q582 242 568 228L507 165Q474 132 474 89Q474 -3 565 -3Z M670 0H841V67H793V347H719V67H670Z" />
          <g transform="translate(596 0)" fill="var(--ink-red)">
            <path d="M312.9 347.2V0H412.4Q452.4 0 470.6 18.4Q488.9 36.9 488.9 79.3V94.5Q488.9 119 479.6 134.1Q470.3 149.3 451.4 154.1Q476.2 160 484.6 181.8Q493.1 203.6 493.1 234.9Q493.1 268.7 486.4 293.9Q479.7 319.2 462.2 333.2Q444.7 347.2 412.4 347.2ZM384.6 130.8H399.6Q409.9 130.8 412.8 123.3Q415.7 115.8 415.7 105.3V70.4Q415.7 53.7 400.1 53.7H384.6ZM391.9 286Q420.5 286 420.5 260.4V217Q420.5 202.2 415.8 193.6Q411.1 185 398.2 185H384.6V285.6Q389.2 286 391.9 286ZM517.2 347.2V0H590.6V288H666.1V347.2ZM774.5 350.3Q730.5 350.3 707.3 325.2Q684 300 684 252.5V87.6Q684 43 707.1 19.9Q730.1 -3.2 774.5 -3.2Q819 -3.2 842 19.9Q865 43 865 87.6V252.5Q865 300 841.8 325.2Q818.5 350.3 774.5 350.3ZM775.2 286.4Q791.8 286.4 791.8 255.9V86.4Q791.8 60.8 775.6 60.8Q757.2 60.8 757.2 87V256.3Q757.2 272.4 761.4 279.4Q765.6 286.4 775.2 286.4ZM982.2 350.3Q938.2 350.3 915 325.2Q891.7 300 891.7 252.5V87.6Q891.7 43 914.8 19.9Q937.8 -3.2 982.2 -3.2Q1026.6 -3.2 1049.7 19.9Q1072.7 43 1072.7 87.6V252.5Q1072.7 300 1049.5 325.2Q1026.2 350.3 982.2 350.3ZM982.8 286.4Q999.5 286.4 999.5 255.9V86.4Q999.5 60.8 983.3 60.8Q964.9 60.8 964.9 87V256.3Q964.9 272.4 969.1 279.4Q973.2 286.4 982.8 286.4ZM1102.3 347.2V0H1203.2Q1242.8 0 1262.9 20.8Q1282.9 41.6 1282.9 81.7V244.2Q1282.9 293.5 1264.6 320.4Q1246.4 347.2 1200.7 347.2ZM1176.1 285.8H1188.8Q1209.1 285.8 1209.1 267.3V88.2Q1209.1 70.8 1204.2 65.8Q1199.3 60.8 1184.3 60.8H1176.1Z" />
          </g>
        </g>
      </svg>
    </h1>
  )
}
