declare namespace JSX {
    interface IntrinsicElements {
      'model-viewer': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string;
        'camera-controls'?: boolean;
        'interaction-prompt'?: string;
        exposure?: string | number;
        'field-of-view'?: string;
        'camera-target'?: string;
        'ar-status'?: string;
        style?: React.CSSProperties;
      };
    }
  }
  