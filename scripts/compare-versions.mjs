export function compareVersions(a, b) {
    const left = a.split('.').map(Number);
    const right = b.split('.').map(Number);

    return left[0] - right[0] || left[1] - right[1] || left[2] - right[2];
}
