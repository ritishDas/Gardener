import { gardener, fetchElement } from "../../gardener.js";

let result;
export function parserWindow(text) {
  result = gardener({
    t: "div",
    cn: [
      "fixed",
      "border-2",
      "border-black",
      "bg-gray-500",
      "text-white",
      "rounded-lg",
      "z-90",
      "w-2/4",
      "h-2/4",
      "left-1/4",
      "flex",
      "flex-col",
      "justify-between",
      "top-1/4",
    ],
    children: [
      {
        t: "div",
        cn: [
          "bg-gray-200",
          "h-15",
          "text-black",
          "rounded-t-lg",
          "flex",
          "items-center",
          "justify-around",
        ],
        children: [
          {
            t: "h3",
            cn: ["font-bold", "p-5"],
            txt: "Parser Window",
          },
          {
            t: "div",
            cn: ["flex", "gap-3"],
            children: [
              {
                t: "button",
                cn: ["p-2", "bg-green-300", "rounded-lg", "cursor-pointer"],
                txt: "Copy Component",
                attr: { id: "copybtn" },
                events: {
                  click: () => {
                    navigator.clipboard.writeText(text);
                    fetchElement("#copybtn").innerText = "copied";
                  },
                },
              },
              {
                t: "button",
                cn: ["p-2", "bg-gray-300", "rounded-lg", "cursor-pointer"],
                txt: "Close",
                events: {
                  click: () => result.remove(),
                },
              },
            ],
          },
        ],
      },
      {
        t: "p",
        cn: ["p-5", "overflow-scroll"],
        txt: text,
      },
    ],
  });

  return result;
}
