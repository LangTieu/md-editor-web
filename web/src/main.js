import { loadDocument } from './renderer.js';

const params = new URLSearchParams(location.search);
loadDocument({ content: '# Welcome\n\nStart writing Markdown.', name: params.get('name') || 'Untitled' });
