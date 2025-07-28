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
            "a-light": any
            "a-plane": any
            "a-sphere": any
            "a-cylinder": any
            "a-cone": any
            "a-torus": any
            "a-dodecahedron": any
            "a-ring": any
            "a-circle": any
            "a-triangle": any
            "a-tetrahedron": any
            "a-octahedron": any
            "a-icosahedron": any
            "a-image": any
            "a-video": any
            "a-sound": any
            "a-assets": any
            "a-asset-item": any
            "a-mixin": any
            "a-animation": any
            "a-cursor": any
            "a-gltf-model": any
            "a-obj-model": any
            "a-collada-model": any
        }
    }
}
