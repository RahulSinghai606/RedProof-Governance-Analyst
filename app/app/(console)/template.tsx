"use client";
import { motion } from "framer-motion";

// Page enter transition for every console route (M3 emphasized easing).
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.45, ease: [0.2, 0, 0, 1] }}>
      {children}
    </motion.div>
  );
}
