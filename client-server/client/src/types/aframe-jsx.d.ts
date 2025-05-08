/* eslint-disable @typescript-eslint/no-explicit-any */
// src/types/aframe-jsx.d.ts

// eslint-disable-next-line @typescript-eslint/no-unused-vars
import * as React from "react"

declare module "react" {
    namespace JSX {
        interface IntrinsicElements {
            "a-scene": any
            "a-box": any
            "a-sky": any
            "a-camera": any
            "a-entity": any
            "a-text": any
        }
    }
}
