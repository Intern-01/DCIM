import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";

import { App } from "./App";

test("renders the DCIM header", () => {
  render(<App />);
  expect(screen.getByText("DCIM")).toBeTruthy();
});
