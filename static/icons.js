/* Built-in SVG icons, so they look the same on every device without an emoji font. */
(function () {
  "use strict";

  var O = "stroke='#2b2d42' stroke-width='2.5' stroke-linejoin='round' stroke-linecap='round'";

  var items = {
    bag: "<path d='M22 22v-5a10 10 0 0 1 20 0v5' fill='none'/><path d='M12 22h40l-3 34H15z' fill='#ff8a65'/><circle cx='25' cy='37' r='2' fill='#2b2d42'/><circle cx='39' cy='37' r='2' fill='#2b2d42'/><path d='M25 44q7 6 14 0' fill='none'/>",
    apple: "<path d='M32 20c-8-8-22-2-20 14 2 14 10 24 20 19 10 5 18-5 20-19 2-16-12-22-20-14z' fill='#ef5350'/><path d='M32 20q0-8 4-12' fill='none'/><path d='M35 14q8-9 15-4-6 8-15 4z' fill='#66bb6a'/><path d='M20 30q1-4 5-5' fill='none' stroke='#fff'/>",
    banana: "<path d='M48 12c10 20 2 46-28 44-8-1-14-4-14-8 0-3 4-4 8-4 14-1 24-14 26-32z' fill='#ffd93b'/><path d='M40 12l1-7h7v7z' fill='#8d6e63'/><path d='M16 50q26 0 30-30' fill='none' stroke='#e0a800'/>",
    orange: "<circle cx='32' cy='36' r='21' fill='#ffa726'/><path d='M32 16q6-11 17-8-4 10-17 8z' fill='#66bb6a'/><g fill='#e07b00' stroke='none'><circle cx='38' cy='40' r='1.8'/><circle cx='43' cy='34' r='1.8'/><circle cx='36' cy='47' r='1.8'/></g><path d='M19 32q2-6 7-8' fill='none' stroke='#fff'/>",
    strawberry: "<path d='M32 58C18 50 10 36 12 26c2-10 12-10 20-8 8-2 18-2 20 8 2 10-6 24-20 32z' fill='#ef5350'/><path d='M18 20l8-4-2-6 8 4 8-4-2 6 8 4-9 1-5 5-5-5z' fill='#66bb6a'/><g fill='#ffe082' stroke='none'><ellipse cx='22' cy='31' rx='1.6' ry='2.4'/><ellipse cx='32' cy='33' rx='1.6' ry='2.4'/><ellipse cx='42' cy='31' rx='1.6' ry='2.4'/><ellipse cx='27' cy='41' rx='1.6' ry='2.4'/><ellipse cx='37' cy='41' rx='1.6' ry='2.4'/><ellipse cx='32' cy='49' rx='1.6' ry='2.4'/></g>",
    grapes: "<path d='M32 18q0-8 6-12' fill='none' stroke-width='3.5'/><path d='M34 12q10-8 16 0-8 6-16 0z' fill='#66bb6a'/><g fill='#9575cd'><circle cx='18' cy='25' r='8'/><circle cx='46' cy='25' r='8'/><circle cx='32' cy='25' r='8'/><circle cx='25' cy='38' r='8'/><circle cx='39' cy='38' r='8'/><circle cx='32' cy='50' r='8'/></g>",
    tomato: "<ellipse cx='32' cy='37' rx='24' ry='20' fill='#f4511e'/><path d='M32 10v8M32 24l-6 4-1-6-11-1 9-5 9 2 9-2 9 5-11 1-1 6z' fill='#43a047'/><path d='M16 36q1-5 5-7' fill='none' stroke='#fff'/>",
    broccoli: "<path d='M25 36h14l2 22H23z' fill='#aed581'/><path d='M14 40c-10-2-9-16 0-17 0-12 14-15 18-8 4-7 18-4 18 8 9 1 10 15 0 17-4 6-12 5-18 1-6 4-14 5-18-1z' fill='#43a047'/><path d='M22 28q3-3 6 0M36 24q3-3 6 0M30 34q3-3 6 0' fill='none' stroke='#2e7d32'/>",
    carrot: "<path d='M40 22q2-12 10-14 0 8-6 14 8-4 12 2-6 4-14 2z' fill='#66bb6a'/><path d='M34 20q14 0 14 14L12 56z' fill='#ff9800'/><path d='M30 26l5 5M22 36l4 4M36 40l-4-4' fill='none'/>",
    bread: "<path d='M14 30C4 26 8 12 32 12s28 14 18 18v24H14z' fill='#e0a15a'/><path d='M20 28c-6-4 0-10 12-10s18 6 12 10v20H20z' fill='#ffe0a8' stroke='none'/>",
    milk: "<path d='M22 8h20v8l8 12v28H14V28l8-12z' fill='#fff'/><path d='M14 28h36v16H14z' fill='#64b5f6'/><path d='M22 16h20' fill='none'/><circle cx='32' cy='36' r='4' fill='#fff'/>",
    cheese: "<path d='M8 30L44 12l12 18v22H8z' fill='#ffd54f'/><path d='M8 30h48' fill='none'/><circle cx='20' cy='41' r='4' fill='#f0a500'/><circle cx='40' cy='38' r='3' fill='#f0a500'/><circle cx='32' cy='46' r='2.5' fill='#f0a500'/>",
    drink: "<path d='M34 18l6-12h8' fill='none'/><path d='M16 20h32l-4 36H20z' fill='#fff'/><path d='M18.5 30h27l-2.7 24.5H21.2z' fill='#ff7043' stroke='none'/><path d='M16 20h32l-4 36H20z' fill='none'/><rect x='13' y='16' width='38' height='7' rx='3' fill='#4dd0e1'/>",
    sweet: "<path d='M20 32L7 20v24zM44 32l13-12v24z' fill='#f48fb1'/><circle cx='32' cy='32' r='14' fill='#ec407a'/><path d='M26 22q8 8 0 20M34 19q8 12 2 25' fill='none' stroke='#fff'/>",
    biscuit: "<circle cx='32' cy='32' r='23' fill='#e8b06a'/><g fill='#6d4c41' stroke='none'><circle cx='24' cy='22' r='4'/><circle cx='40' cy='24' r='3.5'/><circle cx='31' cy='34' r='4'/><circle cx='21' cy='40' r='3'/><circle cx='41' cy='41' r='4'/></g>",
    cake: "<path d='M32 8q6 7 0 11-6-4 0-11z' fill='#ffca28'/><path d='M32 19v7' fill='none'/><path d='M16 40h32l-5 17H21z' fill='#9575cd'/><path d='M12 40c-2-10 8-16 20-16s22 6 20 16z' fill='#f8bbd0'/><path d='M26 44l1 9M38 44l-1 9' fill='none'/>",
    pizza: "<path d='M10 16q22-10 44 0L32 58z' fill='#ffd54f'/><path d='M10 16q22-10 44 0l-3 6q-19-8-38 0z' fill='#d98e4a'/><g fill='#e53935'><circle cx='25' cy='28' r='4'/><circle cx='39' cy='29' r='4'/><circle cx='32' cy='41' r='3.5'/></g>",
    tin: "<path d='M14 14v36c0 8 36 8 36 0V14z' fill='#cfd8dc'/><path d='M14 24c0 7 36 7 36 0v18c0 7-36 7-36 0z' fill='#42a5f5'/><ellipse cx='32' cy='14' rx='18' ry='6' fill='#eceff1'/><circle cx='32' cy='38' r='4' fill='#fff'/>",
    egg: "<path d='M32 8c12 0 20 20 20 30 0 12-9 18-20 18s-20-6-20-18c0-10 8-30 20-30z' fill='#fff3e0'/><circle cx='32' cy='38' r='9' fill='#ffb300'/>",
    cereal: "<g fill='#ffca28'><circle cx='20' cy='28' r='6'/><circle cx='32' cy='24' r='7'/><circle cx='44' cy='28' r='6'/></g><path d='M8 32h48c0 14-10 22-24 22S8 46 8 32z' fill='#4db6ac'/>",
    soap: "<path d='M28 8h14M32 8v10' fill='none'/><rect x='26' y='16' width='12' height='8' fill='#7e57c2'/><rect x='16' y='24' width='32' height='32' rx='8' fill='#b39ddb'/><circle cx='52' cy='18' r='5' fill='#e1f5fe'/><circle cx='10' cy='20' r='4' fill='#e1f5fe'/><path d='M32 32q8 10 0 15-8-5 0-15z' fill='#fff'/>",
    toy: "<circle cx='17' cy='17' r='8' fill='#b07a4f'/><circle cx='47' cy='17' r='8' fill='#b07a4f'/><circle cx='32' cy='34' r='21' fill='#c68b59'/><ellipse cx='32' cy='42' rx='10' ry='8' fill='#f3d2a8'/><g fill='#2b2d42' stroke='none'><circle cx='24' cy='30' r='3'/><circle cx='40' cy='30' r='3'/><ellipse cx='32' cy='39' rx='4' ry='3'/></g><path d='M32 42v4' fill='none'/>",
    book: "<path d='M32 16C24 10 14 10 8 12v38c6-2 16-2 24 4 8-6 18-6 24-4V12c-6-2-16-2-24 4z' fill='#fff'/><path d='M32 16v38' fill='none'/><path d='M14 22q6-1 12 2M14 31q6-1 12 2M38 24q6-3 12-2M38 33q6-3 12-2' fill='none' stroke='#5c6bc0' stroke-width='3'/>",
    pet: "<g fill='#8d6e63'><ellipse cx='14' cy='28' rx='6' ry='8'/><ellipse cx='25' cy='17' rx='6' ry='8'/><ellipse cx='39' cy='17' rx='6' ry='8'/><ellipse cx='50' cy='28' rx='6' ry='8'/><path d='M32 30c10 0 18 12 16 20-2 7-10 4-16 4s-14 3-16-4c-2-8 6-20 16-20z'/></g>",
    mystery: "<rect x='12' y='28' width='40' height='28' rx='3' fill='#ab47bc'/><rect x='8' y='20' width='48' height='11' rx='3' fill='#ce93d8'/><path d='M32 20c-6-12-18-10-14-2 2 3 8 2 14 2zm0 0c6-12 18-10 14-2-2 3-8 2-14 2z' fill='#ffd54f'/><path d='M27 39a5 5 0 1 1 7 4.5q-2 1-2 3.5' fill='none' stroke='#fff' stroke-width='3.5'/><circle cx='32' cy='52' r='2' fill='#fff' stroke='none'/>",
    scan: "<rect x='8' y='14' width='48' height='36' rx='6' fill='#fff'/><path d='M16 22v20M22 22v20M30 22v20M35 22v20M42 22v20M48 22v20' fill='none' stroke-width='3'/><path d='M5 32h54' stroke='#ef5350' stroke-width='4'/>",
    basket: "<path d='M18 28l10-16M46 28L36 12' fill='none' stroke-width='4'/><path d='M10 30h44l-6 24H16z' fill='#ff7043'/><rect x='6' y='24' width='52' height='9' rx='4' fill='#ffab91'/><path d='M24 39v9M32 39v9M40 39v9' fill='none'/>",
    card: "<rect x='6' y='14' width='52' height='36' rx='6' fill='#4fc3f7'/><path d='M6 23h52v8H6z' fill='#2b2d42'/><rect x='13' y='37' width='12' height='7' rx='2' fill='#ffd54f'/><path d='M36 41h14' fill='none'/>",
    coins: "<circle cx='38' cy='26' r='18' fill='#ffb300'/><circle cx='26' cy='38' r='18' fill='#ffd54f'/><circle cx='26' cy='38' r='11' fill='none' stroke='#e09a00'/><path d='M26 31l2 5 5 .5-4 3.5 1.3 5-4.3-2.7-4.3 2.7 1.3-5-4-3.5 5-.5z' fill='#e09a00' stroke='none'/>",
    star: "<path d='M32 6l8 17 18 2-13 13 3 18-16-9-16 9 3-18L6 25l18-2z' fill='#ffd54f'/><g fill='#2b2d42' stroke='none'><circle cx='27' cy='30' r='2.5'/><circle cx='37' cy='30' r='2.5'/></g><path d='M27 36q5 5 10 0' fill='none'/>",
    stop: "<circle cx='32' cy='32' r='24' fill='#ef9a9a'/><path d='M23 23l18 18M41 23L23 41' fill='none' stroke-width='5'/>"
  };

  var ui = {
    back: "<path d='M19 12H5M11 5l-7 7 7 7'/>",
    next: "<path d='M5 12h14M13 5l7 7-7 7'/>",
    check: "<path d='M4 12.5l5 5L20 6.5'/>",
    close: "<path d='M6 6l12 12M18 6L6 18'/>",
    bin: "<path d='M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5'/>",
    plus: "<path d='M12 5v14M5 12h14'/>",
    card: "<rect x='3' y='5' width='18' height='14' rx='2'/><path d='M3 10h18'/>",
    items: "<path d='M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8'/>",
    settings: "<path d='M4 7h10M18 7h2M4 17h2M10 17h10'/><circle cx='16' cy='7' r='2'/><circle cx='8' cy='17' r='2'/>",
    print: "<path d='M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z'/>",
    expand: "<path d='M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'/>",
    edit: "<path d='M4 20h4L19 9l-4-4L4 16zM13 7l4 4'/>",
    eye: "<path d='M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/>",
    eyeoff: "<path d='M3 3l18 18M10 5.2A10 10 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.7M6.5 6.6A17 17 0 0 0 2 12s4 7 10 7a9.6 9.6 0 0 0 5-1.4'/>",
    image: "<rect x='3' y='4' width='18' height='16' rx='2'/><circle cx='9' cy='10' r='2'/><path d='M21 16l-5-5-9 9'/>",
    sound: "<path d='M4 9h4l5-4v14l-5-4H4zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12'/>",
    coin: "<circle cx='12' cy='12' r='9'/><path d='M14.5 9a2.5 2.5 0 0 0-4.5 1.5V16M9 16h6M9 13h4'/>",
    gift: "<rect x='4' y='11' width='16' height='9'/><path d='M3 7h18v4H3zM12 7v13M12 7C9 2 6 5 8 7M12 7c3-5 6-2 4 0'/>",
    clock: "<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3 2'/>",
    repeat: "<path d='M4 11V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 13v2a3 3 0 0 1-3 3H4M7 21l-3-3 3-3'/>",
    hand: "<path d='M9 12V5a1.5 1.5 0 0 1 3 0v6M12 10a1.5 1.5 0 0 1 3 0v1M15 11a1.5 1.5 0 0 1 3 0v4a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-3-4a1.5 1.5 0 0 1 2.5-1.7L9 15'/>",
    shield: "<path d='M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM9 12l2 2 4-4'/>",
    smile: "<circle cx='12' cy='12' r='9'/><path d='M8 14a5 5 0 0 0 8 0M9 9.5h.01M15 9.5h.01'/>",
    camera: "<path d='M3 8h4l2-3h6l2 3h4v11H3z'/><circle cx='12' cy='13' r='4'/>",
    download: "<path d='M12 4v11M7 10l5 5 5-5M5 20h14'/>",
    upload: "<path d='M12 15V4M7 9l5-5 5 5M5 20h14'/>",
    grid: "<rect x='4' y='4' width='6' height='6' rx='1'/><rect x='14' y='4' width='6' height='6' rx='1'/><rect x='4' y='14' width='6' height='6' rx='1'/><rect x='14' y='14' width='6' height='6' rx='1'/>",
    tag: "<path d='M3 12V4h8l10 10-8 8z'/><circle cx='7.5' cy='8.5' r='1'/>"
  };

  window.TillIcons = {
    item: function (name, cls) {
      return "<svg class='icon-item " + (cls || "") + "' viewBox='0 0 64 64' aria-hidden='true' focusable='false' " + O + ">" + (items[name] || items.bag) + "</svg>";
    },
    ui: function (name) {
      return "<svg class='icon-ui' viewBox='0 0 24 24' aria-hidden='true' focusable='false' fill='none' stroke='currentColor' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'>" + (ui[name] || "") + "</svg>";
    }
  };
})();
