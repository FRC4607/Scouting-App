// The drawings of the app, as lines on a field of 24 by 24, and the small component that shows one.
import { h, type FunctionalComponent } from "vue";

export const icons = {
  plus: "M12 5v14M5 12h14",
  minus: "M5 12h14",
  left: "M15 5l-7 7 7 7",
  right: "M9 5l7 7-7 7",
  check: "M5 12.5l4.5 4.5L19 7",
  x: "M6 6l12 12M18 6L6 18",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z",
  alert: "M12 9v4.5M12 16.8h.01M12 3.5l9.5 17h-19z",
  send: "M12 19V6M6 12l6-6 6 6M5 21h14",
  wifioff: "M3 3l18 18M8.5 16a5 5 0 0 1 6 0M5.5 12.5a9.5 9.5 0 0 1 4-2.2M12 19.5h.01M2.5 9a14 14 0 0 1 4-2.6M13 5.6A14 14 0 0 1 21.5 9",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  pencil: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  bars: "M5 20V10M12 20V4M19 20v-7",
  list: "M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01",
  hash: "M9 4L7 20M17 4l-2 16M4 9h16M3 15h16",
  text: "M5 6h14M12 6v13M9 19h6",
  star: "M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6L12 17l-5.1 2.6 1-5.6-4.1-4 5.7-.8z",
  toggle: "M8 7h8a5 5 0 0 1 0 10H8A5 5 0 0 1 8 7zM16 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  rank: "M4 20v-6h5v6M9.5 20V5h5v15M15 20v-9h5v9",
  heading: "M6 5v14M18 5v14M6 12h12",
  note: "M5 4h14v12l-4 4H5zM15 20v-4h4M8 9h8M8 13h4",
  stat: "M4 19h16M6 15l4-5 3 3 5-7",
  image: "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01",
  table: "M4 5h16v14H4zM4 10h16M4 14.5h16M10 5v14",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
  grip: "M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01",
  swap: "M4 9h15M15 5l4 4-4 4M20 15H5M9 19l-4-4 4-4",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  archive: "M3 5h18v4H3zM5 9v10h14V9M10 13h4",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  look: "M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2.2-.6-1.4.3-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01",
  history: "M4 5v5h5M4.6 10A8 8 0 1 1 4 13M12 8v4l3 2",
  phone: "M7 3h10v18H7zM11 17.5h2",
  tablet: "M4 4h16v16H4zM11 17h2",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
};
export type IconName = keyof typeof icons;

/** <Icon name="plus" :size="22" />. Screen readers skip it, so the button around it needs a name. */
export const Icon: FunctionalComponent<{ name: IconName; size?: number }> = ({ name, size = 20 }) =>
  h("svg", {
    class: "icon", viewBox: "0 0 24 24", width: size, height: size, "aria-hidden": "true",
    fill: "none", stroke: "currentColor", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round",
  }, [h("path", { d: icons[name] })]);
Icon.props = ["name", "size"];
