type RunParams = {
    title: string;
    width: number;
};

export const factory = ({ title, width }: RunParams) => ({
    label: `${title}: ${width}px`,
});
