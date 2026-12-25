'use strict';
/* أيقونات خطية مرسومة داخل البرنامج (لا ملفات خارجية). زخرفية: الاسم المكتوب بجانبها هو المقروء. */
const ICONS = {
  home: 'M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6', form: 'M4 5h16v15H4zM4 10h16M9 10v10M14.5 10v10M4 15h16', duty: 'M5 6h14v14H5zM5 10h14M9 3.5V7M15 3.5V7M9.5 15l2 2 3.5-3.5',
  swaps: 'M7 4L4 7l3 3M4 7h13M17 14l3 3-3 3M20 17H7', wajbas: 'M12 4a8 8 0 1 1-8 8M12 8v4l3 2M4 5v4h4', employees: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.5 2.5-6 6-6s6 2.5 6 6M16 4.5a3.5 3.5 0 0 1 0 6M17.5 14.5c2.200.8 3.500 2.800 3.500 5.500',
  complete: 'M5 4h14v16H5zM8.500 9h7M8.500 13h3M13 16l1.500 1.500L18 14', promo: 'M4 20h4v-5H4zM10 20h4V10h-4zM16 20h4V5h-4z', courses: 'M3 9l9-4.500L21 9l-9 4.500zM7 11v5c3 2.500 7 2.500 10 0v-5M21 9v5',
  evals: 'M12 4l2.400 5 5.600.7-4.100 3.800 1.100 5.500-5-2.800-5 2.800 1.100-5.500L4 9.700 9.600 9z', letters: 'M4 6h16v12H4zM4 7l8 6 8-6', reports: 'M6 3.500h8l4 4V20.500H6zM14 3.500v4h4M9 17v-3M12 17v-6M15 17v-4',
  audit: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', tracks: 'M12 4v5M6 20v-5h12v5M12 9v6M9.500 4h5M4 20h4M16 20h4', import: 'M12 4v10M8 10.500l4 4 4-4M4 16v4h16v-4',
  key: 'M8 16.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM11.500 13H20v3.500M16.500 13v2.500', logout: 'M13 4H5v16h8M10 12h10M16.500 8.500L20 12l-3.500 3.500',
  menu: 'M4 7h16M4 12h16M4 17h16', settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z', activities: 'M12 3.500a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM8.500 12.500L7 20.500l5-2.500 5 2.500-1.500-8', cal: 'M5 6h14v14H5zM5 10h14M9 3.500V7M15 3.500V7', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3'
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', class: 'ico', 'aria-hidden': 'true', focusable: 'false' })) svg.setAttribute(k, v);
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}
