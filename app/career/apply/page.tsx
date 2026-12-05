import type { Metadata } from "next";
import { CareerFooter, CareerHeader } from "../career-chrome";
import { ApplyApp } from "./apply-client";

export const metadata: Metadata = { title: "Apply | Careers | Skill Mountain Academy", robots: { index: false, follow: false } };

export default function ApplyPage() {
  return (
    <>
      <CareerHeader />
      <main id="main" className="min-h-[70vh] overflow-x-clip bg-paper"><ApplyApp /></main>
      <CareerFooter />
    </>
  );
}
