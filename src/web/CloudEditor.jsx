import React from 'react';
import App from '../App.jsx';
import EditorContextMenu from './EditorContextMenu.jsx';

export default function CloudEditor() {
  return <App ContextMenu={EditorContextMenu}/>;
}
