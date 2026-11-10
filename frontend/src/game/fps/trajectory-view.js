import * as THREE from 'three';

export class TrajectoryView {
  constructor(scene) {
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 241), 3));
    this.geometry.setAttribute('lineDistance', new THREE.BufferAttribute(new Float32Array(241), 1));
    this.line = new THREE.Line(this.geometry, new THREE.LineDashedMaterial({ color: '#244b3c', dashSize: .14, gapSize: .09, transparent: true, opacity: 1, depthWrite: false }));
    this.line.frustumCulled = false;
    this.segments = new THREE.InstancedMesh(new THREE.CylinderGeometry(.022, .022, 1, 6), new THREE.MeshBasicMaterial({ color: '#244b3c', transparent: true, opacity: 1, depthWrite: false }), 240);
    this.segments.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.segments.frustumCulled = false;
    this.marker = new THREE.Mesh(new THREE.RingGeometry(.10, .24, 32), new THREE.MeshBasicMaterial({ color: '#244b3c', side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false }));
    this.markerGold = new THREE.Mesh(new THREE.RingGeometry(.135, .205, 32), new THREE.MeshBasicMaterial({ color: '#ffd36c', side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false }));
    this.markerGold.position.z = .002;
    this.marker.add(this.markerGold);
    this.transform = new THREE.Object3D();
    this.direction = new THREE.Vector3();
    this.segmentAxis = new THREE.Vector3(0, 1, 0);
    this.markerAxis = new THREE.Vector3(0, 0, 1);
    this.cameraPosition = new THREE.Vector3();
    this.cameraForward = new THREE.Vector3();
    scene.add(this.line, this.segments, this.marker);
    this.update(null);
  }
  update(trajectory, camera = null, viewportHeight = 720) {
    this.trajectory = trajectory;
    this.line.visible = Boolean(trajectory?.points.length > 1);
    this.segments.visible = this.line.visible;
    this.marker.visible = Boolean(this.line.visible && trajectory.firstContact);
    if (!this.line.visible) return;
    if (camera) {
      camera.updateWorldMatrix(true, false);
      this.cameraPosition.setFromMatrixPosition(camera.matrixWorld);
      this.cameraForward.set(0, 0, -1).transformDirection(camera.matrixWorld);
    }
    const unitsPerPixel = camera ? 2 / (viewportHeight * camera.projectionMatrix.elements[5]) : 0;
    const minimumDepth = camera ? Math.max(.7, camera.near + .05) : 0;
    const points = trajectory.points, count = Math.min(points.length, 241), positions = this.geometry.getAttribute('position');
    for (let i = 0; i < count; i++) positions.setXYZ(i, points[i].x, points[i].y, points[i].z);
    positions.needsUpdate = true;
    this.geometry.setDrawRange(0, count);
    const distances = this.geometry.getAttribute('lineDistance');
    let distance = 0, segmentCount = 0;
    for (let i = 0; i < count; i++) {
      const point = points[i];
      if (i) {
        const previous = points[i - 1];
        this.direction.set(point.x - previous.x, point.y - previous.y, point.z - previous.z);
        const length = this.direction.length();
        distance += length;
        let start = 0, end = 1, radiusScale = 1;
        if (camera) {
          const startDepth = this.viewDepth(previous), endDepth = this.viewDepth(point);
          if (Math.max(startDepth, endDepth) < minimumDepth) end = 0;
          else {
            if (startDepth < minimumDepth) start = (minimumDepth - startDepth) / (endDepth - startDepth);
            if (endDepth < minimumDepth) end = (minimumDepth - startDepth) / (endDepth - startDepth);
            radiusScale = Math.min(1, 2 * unitsPerPixel * Math.max(minimumDepth, Math.min(startDepth, endDepth)) / .022);
          }
        }
        if (length > 0 && end > start) {
          this.transform.position.copy(previous).addScaledVector(this.direction, (start + end) / 2);
          this.transform.quaternion.setFromUnitVectors(this.segmentAxis, this.direction.divideScalar(length));
          this.transform.scale.set(radiusScale, length * (end - start) * .72, radiusScale);
          this.transform.updateMatrix();
          this.segments.setMatrixAt(segmentCount++, this.transform.matrix);
        }
      }
      distances.setX(i, distance);
    }
    this.segments.count = segmentCount;
    this.segments.visible = segmentCount > 0;
    this.segments.instanceMatrix.needsUpdate = true;
    distances.needsUpdate = true;
    if (this.marker.visible) {
      const { normal } = trajectory.firstContact;
      const position = trajectory.firstContact.surfacePosition || trajectory.firstContact.position;
      this.direction.set(normal.x, normal.y, normal.z).normalize();
      this.marker.position.set(position.x, position.y, position.z).addScaledVector(this.direction, .008);
      this.marker.quaternion.setFromUnitVectors(this.markerAxis, this.direction);
      const depth = camera ? this.viewDepth(this.marker.position) : 0;
      this.marker.visible = !camera || depth > camera.near + .01;
      this.marker.scale.setScalar(camera ? Math.min(1, 14 * unitsPerPixel * Math.max(0, depth) / .24) : 1);
    }
  }
  viewDepth(point) {
    return (point.x - this.cameraPosition.x) * this.cameraForward.x
      + (point.y - this.cameraPosition.y) * this.cameraForward.y
      + (point.z - this.cameraPosition.z) * this.cameraForward.z;
  }
  inspect() {
    return { visible: this.line.visible, pointCount: this.line.visible ? this.geometry.drawRange.count : 0,
      weaponId: this.trajectory?.weaponId ?? null, points: this.trajectory?.points.map(point => ({ ...point })) ?? [],
      firstContact: this.trajectory?.firstContact ? structuredClone(this.trajectory.firstContact) : null };
  }
  dispose() {
    this.segments.dispose();
    for (const mesh of [this.line, this.segments, this.markerGold, this.marker]) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh.material.dispose(); }
  }
}
