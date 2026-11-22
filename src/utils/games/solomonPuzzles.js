// The puzzles for Solomon's Find Mate, as FEN positions with the side to move on the move. Easy is mate in 1,
// Medium mate in 2 and Hard mate in 3. test/solomon.test.js checks every one: it has a forced mate in exactly that many
// moves. tools/find-mate-puzzles.js finds more, and each Medium and Hard one has a single mating first move.
const PUZZLES = {
  easy: [
    '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1',
    'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    '6rk/6pp/8/6N1/8/8/8/6K1 w - - 0 1',
    'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    '5K1k/Q7/5p2/8/8/1R2p3/8/r7 w - - 0 1',
    '2kB4/6b1/3Q4/8/8/6K1/8/6n1 w - - 0 1',
    '4k3/1bR5/8/8/p7/8/5PR1/K7 w - - 0 1',
    '8/1Q6/4Kn2/k7/1n5p/2R5/8/8 w - - 0 1',
  ],
  medium: [
    '3R4/3K1n2/n7/8/8/2R3Q1/p3k3/4b3 w - - 0 1',
    '7k/4p3/7P/Q7/8/3r4/8/4K3 w - - 0 1',
    '2R5/4p3/8/4K3/1k6/8/8/1b2R3 w - - 0 1',
    '2k5/2P3Q1/2pK3n/8/8/8/8/4Q3 w - - 0 1',
    '1K3Q1n/8/8/k4p2/8/1B6/2p5/8 w - - 0 1',
    '3bB3/5p2/1p6/8/3k2K1/2R2R2/8/8 w - - 0 1',
    '8/5K1k/2n5/8/6q1/1Pp3p1/8/2R5 w - - 0 1',
    '8/7q/6k1/1K6/8/8/5R2/2R3n1 w - - 0 1',
  ],
  hard: [
    '3qR3/1k6/1p6/3K2P1/8/8/Q7/8 w - - 0 1',
    '8/6R1/1B4p1/8/4r2k/5K1p/8/8 w - - 0 1',
    '1Q6/4p3/P4Bp1/8/k6q/8/8/5K2 w - - 0 1',
    '8/1k6/4B3/2K5/6R1/6np/8/8 w - - 0 1',
    '2r5/8/8/8/P4p2/8/Q3K2k/8 w - - 0 1',
    '8/R1K2k2/8/8/2R2p2/1Np5/8/8 w - - 0 1',
    '5R2/3R4/8/8/6p1/2K5/3q4/7k w - - 0 1',
    '3K4/3p4/k7/6p1/4R3/2R4Q/4b3/8 w - - 0 1',
  ],
};

module.exports = { PUZZLES };
